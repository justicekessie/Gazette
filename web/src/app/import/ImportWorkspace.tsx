"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { compareVersions, type ClauseLike, type ParsedImport } from "@/lib/import/types";
import { importDraftAction, importVersionAction } from "@/app/actions";
import { ClauseEditor, type ClauseStatus, type EditableClause } from "@/components/ClauseEditor";
import { FileImport, IMPORT_STASH, ImportNotes } from "@/components/FileImport";
import { Diff } from "@/components/Diff";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

export interface ImportTarget { slug: string; title: string; track: string; currentVersion: string; clauses: ClauseLike[] }

export function ImportWorkspace({ target, canStartDraft, isClerk, aiReady }: { target: ImportTarget | null; canStartDraft: boolean; isClerk: boolean; aiReady: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [clauses, setClauses] = useState<EditableClause[]>([]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [label, setLabel] = useState("");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  /** Drafts have no public page, so a saved draft is confirmed here. */
  const [saved, setSaved] = useState<{ title: string; version: string; slug: string } | null>(null);

  const load = (p: ParsedImport) => {
    setParsed(p); setClauses(p.clauses); setTitle(p.title); setSummary(p.summary); setLabel(p.versionLabel); setChecked(false); setError("");
  };
  // A file already read elsewhere (e.g. the Clerk's Office) is handed over without reading it again.
  useEffect(() => {
    const raw = sessionStorage.getItem(IMPORT_STASH);
    if (!raw) return;
    sessionStorage.removeItem(IMPORT_STASH);
    try { load(JSON.parse(raw) as ParsedImport); } catch { /* ignore a stale stash */ }
  }, []);

  const changes = useMemo(() => (target ? compareVersions(target.clauses, clauses) : null), [target, clauses]);
  const statuses = useMemo(() => {
    const out: (ClauseStatus | undefined)[] = [];
    changes?.pairs.forEach((p) => { if (p.to !== null) out[p.to] = p.status as ClauseStatus; });
    return out;
  }, [changes]);
  const removed = changes?.pairs.filter((p) => p.status === "removed").map((p) => target!.clauses[p.from!]) ?? [];
  const plain = () => clauses.map(({ part, heading, text }) => ({ part, heading, text }));

  const asVersion = (slug: string) => {
    if (!parsed) return;
    sessionStorage.setItem(IMPORT_STASH, JSON.stringify({ ...parsed, clauses }));
    router.push(`/import?bill=${encodeURIComponent(slug)}`);
  };
  const saveVersion = () => start(async () => {
    setError("");
    const r = await importVersionAction({ billSlug: target!.slug, clauses: plain(), label, reason, fileName: parsed?.fileName });
    if (!r.ok) return setError(r.error);
    toast(`Recorded as version ${r.data.version}: ${r.data.summary}.`, "check");
    if (target!.track === "gazetted") router.push(`/bills/${r.data.slug}?tab=versions`);
    else { setSaved({ title: target!.title, version: r.data.version, slug: r.data.slug }); setParsed(null); }
  });
  const saveDraft = () => start(async () => {
    setError("");
    const r = await importDraftAction({ title, summary, clauses: plain(), fileName: parsed?.fileName });
    if (!r.ok) return setError(r.error);
    toast("Draft created. Only you can see it until you invite others.", "check");
    setSaved({ title, version: "0.1", slug: r.data.slug }); setParsed(null);
  });

  const gazetted = target?.track === "gazetted";
  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <h1>{target ? "Import a new version" : "Import a bill from a file"}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {target
          ? <>Upload the new text of <Link href={`/bills/${target.slug}`}><b>{target.title}</b></Link> (now v{target.currentVersion}). You will see what changed before anything is saved.{gazetted && " The text as gazetted (v1.0) is never changed; this updates the working draft."}</>
          : canStartDraft
            ? "Upload a bill you have drafted to start a private draft, or a new version of one of your drafts. You check every clause before it is saved."
            : "Upload a bill to record a new version of a gazetted bill. To bring in a newly gazetted bill, use the Clerk’s Office."}
      </p>

      {saved && <div className="flag ok" style={{ marginBottom: 12 }}><Icon name="check" size={14} /><div><b>{saved.title} saved as version {saved.version}</b>The draft is private to you and its sponsors. To record a later version, upload it here again: it will be matched to this draft.</div></div>}
      <div className="card" style={{ padding: "6px 18px 18px" }}>
        <div className="field">
          <label>File</label>
          <FileImport aiReady={aiReady} onParsed={load} />
        </div>
        {parsed && <ImportNotes parsed={parsed} />}

        {!target && parsed && parsed.matches.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <h3 style={{ margin: "0 0 8px" }}>Is this a new version of a bill already here?</h3>
            {parsed.matches.map((m) => (
              <div key={m.slug} className="card import-match">
                <div style={{ flex: 1, minWidth: 200 }}><b>{m.title}</b> <span className="faint">v{m.currentVersion} · {m.track === "draft" ? "your draft" : "gazetted"}</span>
                  <div className="faint" style={{ fontSize: 12.5 }}>{m.changes.same} clauses the same, {m.changes.changed} changed, {m.changes.added} new, {m.changes.removed} missing</div></div>
                <button className="btn sm primary" type="button" onClick={() => asVersion(m.slug)}>Import as new version</button>
              </div>
            ))}
          </div>
        )}

        {parsed && !target && !canStartDraft && isClerk && (
          <div className="flag ok" style={{ marginTop: 8 }}><Icon name="info" size={14} /><div>To bring this in as a newly gazetted bill, upload it on the <Link href="/clerk?tab=intake">New gazetted bill</Link> tab of the Clerk’s Office, which also records the Gazette notice.</div></div>
        )}

        {parsed && (target || canStartDraft) && (
          <div style={{ marginTop: 16 }}>
            {target ? (
              <div className="field">
                <label htmlFor="im-label">Which version is this?</label>
                <input id="im-label" type="text" placeholder="e.g. As amended by the Committee" value={label} onChange={(e) => setLabel(e.target.value)} />
                {gazetted && <><label htmlFor="im-reason">Public reason for recording it</label>
                  <textarea id="im-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Text as amended at the Consideration Stage, Votes and Proceedings No. 31." /></>}
                {changes && <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                  <span className="pill outline">{changes.same} unchanged</span><span className="pill gold">{changes.changed} changed</span><span className="pill green">{changes.added} new</span><span className="pill red">{changes.removed} removed</span>
                </div>}
              </div>
            ) : (
              <div className="field">
                <label htmlFor="im-title">Title</label>
                <input id="im-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Persons with Disability (Accessibility) Bill, 2026" />
                <label htmlFor="im-summary">Summary for citizens</label>
                <textarea id="im-summary" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="One or two plain sentences on what the bill does." />
              </div>
            )}

            <h3 style={{ margin: "16px 0 8px" }}>{clauses.length} clause{clauses.length === 1 ? "" : "s"} to check</h3>
            <ClauseEditor clauses={clauses} onChange={setClauses} statuses={target ? statuses : undefined}
              extra={(i) => {
                const p = changes?.pairs.find((x) => x.to === i);
                return p?.status === "changed" && p.from !== null ? <details style={{ marginTop: 6 }}><summary className="faint" style={{ fontSize: 12.5, cursor: "pointer" }}>Compare with v{target!.currentVersion}</summary><Diff from={target!.clauses[p.from].text} to={clauses[i].text} /></details> : null;
              }} />
            {removed.length > 0 && (
              <div className="flag warning" style={{ marginTop: 12 }}><Icon name="alert" size={14} /><div><b>Not in the new file</b>{removed.map((c) => c.heading).join("; ")}. {gazetted ? "They stay on the record, marked omitted." : "They are removed from the draft, or marked omitted if people have commented on them."}</div></div>
            )}

            {error && <div className="err" role="alert" style={{ marginTop: 10 }}>{error}</div>}
            <div className="row" style={{ marginTop: 16, flexWrap: "wrap" }}>
              <label className="row" style={{ fontSize: 13, gap: 6 }}><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I have checked every clause against the original file.</label>
              <span className="spacer" />
              {target
                ? <button className="btn primary" disabled={pending || !clauses.length || !checked} onClick={saveVersion}>Record as v{nextLabel(target.currentVersion)}</button>
                : <button className="btn primary" disabled={pending || !clauses.length || !checked} onClick={saveDraft}>Start private draft</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function nextLabel(v: string) {
  const [maj, min] = v.split(".").map(Number);
  return `${maj}.${(min || 0) + 1}`;
}

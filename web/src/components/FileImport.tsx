"use client";
import { useRef, useState } from "react";
import { IMPORT_EXTENSIONS, IMPORT_MAX_BYTES, type ParsedImport } from "@/lib/import/types";
import { Icon } from "./Icon";

/** Uploads a bill file to /api/import and hands back the parsed structure. Nothing is saved. */
export function FileImport({ onParsed, aiReady }: { onParsed: (p: ParsedImport) => void; aiReady: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const read = async () => {
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) return setError(`The file is too large. Upload a file under ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
    setBusy(true); setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/import", { method: "POST", body });
      const r = (await res.json().catch(() => null)) as { ok: true; data: ParsedImport } | { ok: false; error: string } | null;
      if (!r) setError(res.status === 413 ? "The file is too large to upload." : "The file could not be read. Please try again.");
      else if (!r.ok) setError(r.error);
      else onParsed(r.data);
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="file-import">
      <div className="row" style={{ flexWrap: "wrap" }}>
        <input ref={input} type="file" aria-label="Bill file" accept={[...IMPORT_EXTENSIONS, "application/pdf"].join(",")} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(""); }} />
        <button className="btn" type="button" disabled={!file || busy} onClick={read}>{busy ? <span className="spinner" /> : <Icon name={aiReady ? "spark" : "scale"} size={14} />} {busy ? "Reading…" : "Read file"}</button>
      </div>
      <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}>
        PDF, Word (.docx), Markdown or text, up to {IMPORT_MAX_BYTES / 1024 / 1024} MB.{" "}
        {aiReady ? "AI reads the file into parts and clauses; a long bill can take a minute or two. Nothing is saved until you confirm." : "AI reading is not set up, so clauses are split by rules. Nothing is saved until you confirm."}
      </div>
      {error && <div className="err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}

/** What the reader found: which engine, warnings, and what the reviewer must check. */
export function ImportNotes({ parsed }: { parsed: ParsedImport }) {
  return (
    <div style={{ display: "grid", gap: 6, margin: "12px 0" }}>
      <div className="faint" style={{ fontSize: 12.5 }}>
        Read from <b>{parsed.fileName}</b> {parsed.engine === "openai" ? `by AI (${parsed.model})` : "by the rule-based splitter"}
        {parsed.versionLabel && <> · the document calls itself <b>{parsed.versionLabel}</b></>}
      </div>
      {parsed.warnings.map((w, i) => <div key={i} className="flag warning"><Icon name="alert" size={14} /><div>{w}</div></div>)}
    </div>
  );
}

export const IMPORT_STASH = "gazette-import";

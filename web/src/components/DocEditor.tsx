"use client";
/**
 * An editor for official documents: business statements, committee reports, rulings, opinions.
 * Light formatting ("# heading", "- item", "**bold**"), templates, a preview, sign-off and print.
 * Rendering builds elements, never raw HTML, so nothing typed can run as code.
 */
import { Fragment, useRef, useState } from "react";

export type DocTemplate = { name: string; body: string };

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((t, i) => (t.startsWith("**") && t.endsWith("**") ? <b key={i}>{t.slice(2, -2)}</b> : <Fragment key={i}>{t}</Fragment>));
}
export function DocPreview({ body }: { body: string }) {
  const blocks = body.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="doc-preview">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (/^#{1,3}\s/.test(b)) { const lvl = b.match(/^#+/)![0].length; const t = b.replace(/^#+\s*/, ""); return lvl === 1 ? <h2 key={i}>{inline(t)}</h2> : <h3 key={i}>{inline(t)}</h3>; }
        if (lines.every((l) => /^\s*[-•]\s/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-•]\s/, ""))}</li>)}</ul>;
        if (lines.every((l) => /^\s*\d+\.\s/.test(l))) return <ol key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+\.\s/, ""))}</li>)}</ol>;
        return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>;
      })}
    </div>
  );
}

export function DocEditor({ value, onChange, templates = [], title, readOnly, signedOff, onSignOff, signLabel = "Sign off", rows = 16 }: {
  value: string; onChange: (v: string) => void; templates?: DocTemplate[]; title: string; readOnly?: boolean;
  signedOff?: string | null; onSignOff?: () => void; signLabel?: string; rows?: number;
}) {
  const [mode, setMode] = useState<"write" | "preview">(readOnly ? "preview" : "write");
  const ta = useRef<HTMLTextAreaElement>(null);
  const wrapLine = (prefix: string) => {
    const el = ta.current; if (!el) return;
    const a = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
    onChange(value.slice(0, a) + prefix + value.slice(a));
    requestAnimationFrame(() => el.focus());
  };
  const bold = () => {
    const el = ta.current; if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    onChange(value.slice(0, a) + "**" + (value.slice(a, b) || "bold") + "**" + value.slice(b));
  };
  const print = () => {
    const w = window.open("", "_blank", "width=820,height=1000");
    const node = document.getElementById(`doc-print-${title.replace(/\W+/g, "-")}`);
    if (!w || !node) return;
    w.document.write(`<!doctype html><title>${title.replace(/</g, "&lt;")}</title><style>body{font:16px/1.6 Georgia,serif;max-width:720px;margin:40px auto;color:#16181B}h1{font-weight:400}h2,h3{font-weight:400}</style><h1>${title.replace(/</g, "&lt;")}</h1>${node.innerHTML}`);
    w.document.close(); w.focus(); w.print();
  };
  return (
    <div className="doc-ed">
      <div className="le-bar" role="toolbar" aria-label={`${title} tools`}>
        {!readOnly && mode === "write" && <>
          <button type="button" onClick={() => wrapLine("# ")}>Heading</button>
          <button type="button" onClick={() => wrapLine("- ")}>• List</button>
          <button type="button" onClick={() => wrapLine("1. ")}>1. List</button>
          <button type="button" onClick={bold}><b>B</b></button>
          {templates.length > 0 && (
            <select aria-label="Start from a template" value="" onChange={(e) => { const t = templates.find((x) => x.name === e.target.value); if (t && (!value.trim() || window.confirm("Replace what is written with this template?"))) onChange(t.body); }}>
              <option value="">Template…</option>{templates.map((t) => <option key={t.name}>{t.name}</option>)}
            </select>
          )}
        </>}
        <span className="le-tabs" role="tablist" aria-label="View">
          {!readOnly && <button type="button" role="tab" aria-selected={mode === "write"} className={mode === "write" ? "on" : ""} onClick={() => setMode("write")}>Write</button>}
          <button type="button" role="tab" aria-selected={mode === "preview"} className={mode === "preview" ? "on" : ""} onClick={() => setMode("preview")}>Preview</button>
        </span>
      </div>
      {mode === "write" && !readOnly
        ? <textarea ref={ta} className="le-text doc-text" aria-label={title} value={value} rows={rows} onChange={(e) => onChange(e.target.value)} />
        : <div id={`doc-print-${title.replace(/\W+/g, "-")}`} className="le-structure"><DocPreview body={value} /></div>}
      {mode === "write" && !readOnly && <div id={`doc-print-${title.replace(/\W+/g, "-")}`} hidden><DocPreview body={value} /></div>}
      <div className="le-checks">
        {signedOff ? <span className="ok-t">✓ {signedOff}</span> : onSignOff && <button type="button" className="btn sm primary" onClick={onSignOff} disabled={!value.trim()}>{signLabel}</button>}
        <button type="button" className="btn sm" onClick={print} disabled={!value.trim()}>Print or save as PDF</button>
        <span className="muted le-count">{value.trim() ? value.trim().split(/\s+/).length : 0} words</span>
      </div>
    </div>
  );
}

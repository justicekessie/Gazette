"use client";
/**
 * An editor for official documents: business statements, committee reports, rulings, opinions.
 * Light formatting ("# heading", "- item", "**bold**"), templates, a preview, sign-off and print.
 * Rendering builds elements, never raw HTML, so nothing typed can run as code.
 */
import { Fragment, useRef, useState } from "react";
import { useFullScreen } from "./useFullScreen";

export type DocTemplate = { name: string; body: string };

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((t, i) => (t.startsWith("**") && t.endsWith("**") ? <b key={i}>{t.slice(2, -2)}</b> : <Fragment key={i}>{t}</Fragment>));
}
export function DocPreview({ body }: { body: string }) {
  // Read line by line: headings, runs of list items, and paragraphs (lines joined until a blank line).
  type B = { t: "h1" | "h2" | "p"; text: string[] } | { t: "ul" | "ol"; items: string[] };
  const out: B[] = [];
  for (const raw of body.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd(), last = out[out.length - 1];
    if (!line.trim()) { out.push({ t: "p", text: [] }); continue; }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { out.push({ t: h[1].length === 1 ? "h1" : "h2", text: [h[2]] }); continue; }
    const ul = line.match(/^\s*[-•]\s+(.*)$/), ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ul || ol) { const t = ul ? "ul" : "ol"; if (last && last.t === t) last.items.push((ul ?? ol)![1]); else out.push({ t, items: [(ul ?? ol)![1]] }); continue; }
    if (last && last.t === "p" && "text" in last && last.text.length) last.text.push(line); else out.push({ t: "p", text: [line] });
  }
  return (
    <div className="doc-preview">
      {out.map((b, i) => b.t === "h1" ? <h2 key={i}>{inline(b.text[0])}</h2>
        : b.t === "h2" ? <h3 key={i}>{inline(b.text[0])}</h3>
        : b.t === "ul" ? <ul key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>
        : b.t === "ol" ? <ol key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ol>
        : "text" in b && b.text.length ? <p key={i}>{b.text.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p> : null)}
    </div>
  );
}

export function DocEditor({ value, onChange, templates = [], title, readOnly, signedOff, onSignOff, signLabel = "Sign off", rows = 16 }: {
  value: string; onChange: (v: string) => void; templates?: DocTemplate[]; title: string; readOnly?: boolean;
  signedOff?: string | null; onSignOff?: () => void; signLabel?: string; rows?: number;
}) {
  const [mode, setMode] = useState<"write" | "preview">(readOnly ? "preview" : "write");
  const [full, setFull] = useFullScreen();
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
    <div className={`doc-ed${full ? " ed-full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? title : undefined}>
      {!full && <div className="ed-cap"><span>Document</span><i aria-hidden /><em>{title}</em></div>}
      {full && <div className="ed-full-head"><span className="ed-full-k">Document</span><b>{title}</b><span className="spacer" /><span className="muted">Esc to leave</span><button type="button" className="btn sm primary" onClick={() => setFull(false)}>Done</button></div>}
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
        {!full && <button type="button" className="ed-expand" onClick={() => setFull(true)} title="Write with the whole screen" aria-label="Full screen">⤢</button>}
      </div>
      {full && mode === "write" && !readOnly
        ? <div className="ed-split"><textarea ref={ta} className="le-text doc-text" aria-label={title} value={value} onChange={(e) => onChange(e.target.value)} autoFocus /><div className="ed-live doc-live"><span className="ed-live-k">As it will read</span><DocPreview body={value} /></div></div>
        : mode === "write" && !readOnly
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

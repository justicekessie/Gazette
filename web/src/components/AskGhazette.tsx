"use client";
/**
 * Ask Ghazette: a floating assistant on the reading page.
 * Closed: a button. Composing: the button opens into a question box with suggestions.
 * Answered: a frosted-glass panel with the conversation; minimise returns to the button.
 */
import { useEffect, useRef, useState } from "react";
import { askBill, type AskAnswer } from "@/app/guide-actions";
import { Icon } from "./Icon";

type Turn = { q: string; a: AskAnswer | null };
type Mode = "closed" | "compose" | "open";

export function AskGhazette({ slug, version, title, clause, aiAvailable, onCite }: {
  slug: string; version: string; title: string; clause?: { key: string; num: number; heading: string };
  aiAvailable: boolean; onCite: (key: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("closed");
  const [q, setQ] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const fab = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (mode !== "closed") input.current?.focus(); }, [mode]);
  useEffect(() => { thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" }); }, [turns, busy]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mode !== "closed") { e.preventDefault(); minimise(); }
      if (e.key === "a" && (e.metaKey || e.ctrlKey) && e.shiftKey) { e.preventDefault(); setMode(turns.length ? "open" : "compose"); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const minimise = () => { setMode("closed"); requestAnimationFrame(() => fab.current?.focus()); };

  async function ask(question = q) {
    const text = question.trim();
    if (text.length < 3 || busy) return;
    setQ(""); setMode("open"); setBusy(true);
    setTurns((t) => [...t, { q: text, a: null }]);
    const history = turns.filter((t) => t.a).slice(-3).map((t) => ({ q: t.q, a: t.a!.answer }));
    const a = await askBill({ slug, version, question: text, clause: clause?.key, history }).catch(() => null);
    setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a: a ?? { mode: "match", answer: "Something went wrong. Please try again.", points: [], silent: true, followUps: [] } } : x)));
    setBusy(false);
    setMode((m) => { if (m === "closed") setUnseen(true); return m; });
  }

  const suggestions = [
    ...(clause ? [`What does clause ${clause.num}, ${clause.heading}, mean for me?`] : []),
    "What does this bill do, in plain words?",
    "Who would have to do something new?",
    "What are the penalties?",
  ];
  const last = turns.at(-1)?.a;
  const followUps = !busy && last?.followUps.length ? last.followUps : suggestions.slice(0, 3);

  const composer = (
    <form className="ask-compose" onSubmit={(e) => { e.preventDefault(); ask(); }}>
      <textarea ref={input} rows={mode === "open" ? 1 : 2} value={q} maxLength={600} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }}
        placeholder={mode === "open" ? "Ask a follow-up…" : "Ask anything about this bill…"} aria-label="Your question about this bill" />
      <button className="ask-send" disabled={busy || q.trim().length < 3} aria-label="Ask"><Icon name="arrow" size={16} /></button>
    </form>
  );

  return (
    <>
      {mode === "closed" && (
        <button ref={fab} className="ask-fab" onClick={() => { setUnseen(false); setMode(turns.length ? "open" : "compose"); }} aria-label="Ask Ghazette about this bill">
          <Icon name="spark" size={17} /><span>Ask Ghazette</span>{(unseen || busy) && <i className={busy ? "busy" : ""} aria-hidden />}
        </button>
      )}

      {mode === "compose" && (
        <div className="ask-pop" role="dialog" aria-label="Ask Ghazette">
          <div className="ask-pop-head"><span><Icon name="spark" size={14} /> Ask about the {title}</span>
            <button className="ask-icon" onClick={minimise} aria-label="Close"><Icon name="x" size={15} /></button></div>
          {composer}
          <div className="ask-chips">{suggestions.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>
          <p className="ask-note">{aiAvailable ? "Answers come only from this bill's text, with the clause quoted. Leave out personal details: questions go to an AI service." : "Answers point you to the clauses that match your words. Sign in for AI explanations where available."}</p>
        </div>
      )}

      {mode === "open" && (
        <div className="ask-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) minimise(); }}>
          <section className="ask-glass" role="dialog" aria-modal="true" aria-label="Ask Ghazette">
            <header className="ask-glass-head">
              <div><span className="ask-brand"><Icon name="spark" size={14} /> Ask Ghazette</span><b>{title}</b></div>
              <button className="ask-icon" onClick={() => { setTurns([]); setMode("compose"); }} title="New conversation" aria-label="New conversation"><Icon name="plus" size={15} /></button>
              <button className="ask-icon" onClick={minimise} title="Minimise (Esc)" aria-label="Minimise"><span className="ask-min" /></button>
            </header>
            <div className="ask-thread" ref={thread} aria-live="polite">
              {turns.map((t, i) => (
                <div key={i} className="ask-turn">
                  <p className="ask-q">{t.q}</p>
                  {!t.a ? <div className="ask-thinking"><i /><i /><i /><span>Reading the clauses…</span></div> : (
                    <div className="ask-a">
                      <p className="ask-answer">{t.a.answer}</p>
                      {t.a.points.map((p) => (
                        <button key={p.key + p.quote.slice(0, 10)} className="ask-cite" onClick={() => { onCite(p.key); minimise(); }}>
                          <span className="ask-cite-n">Clause {p.num} · {p.heading}</span>
                          <span className="ask-cite-x">{p.explanation}</span>
                          <q>{p.quote}</q>
                          <span className="ask-cite-go">Read it in the bill →</span>
                        </button>
                      ))}
                      <p className="ask-mode">{t.a.mode === "ai" ? "AI explanation from this bill's text. Check the quoted clause before relying on it. Not legal advice." : "Clause matching, no AI. Not legal advice."}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="ask-foot">
              {!busy && <div className="ask-chips">{followUps.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>}
              {composer}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

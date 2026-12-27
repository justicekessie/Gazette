"use client";
import { useEffect, useRef, useState } from "react";
import { consult } from "@/app/guide-actions";
import { audiences, rankClauses } from "@/lib/guide";
import type { BillView } from "@/lib/queries";
import { PROPOSAL_STATUS_LABEL } from "@/lib/domain";
import { Diff } from "./Diff";

type Audience = keyof typeof audiences;
type Answer = { num: number; answer: string; quote: string };
export function Guide({
  view,
  select,
  lang,
  propose,
}: {
  view: BillView;
  select: (key: string) => void;
  lang: string;
  propose?: (key: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [audience, setAudience] = useState<Audience>("Everyone");
  const [result, setResult] = useState<{ items: Answer[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [audioError, setError] = useState(false);
  const [compare, setCompare] = useState("");
  const mine = view.proposals.filter((p) => p.mine || p.supported);
  const translations = view.translations.filter((t) => t.language === lang);
  const changed = view.clauses.filter((c) => c.text !== c.gazettedText);
  const current = changed.find((c) => c.key === compare) ?? changed[0];
  const player = useRef<HTMLAudioElement | null>(null);
  const stopped = useRef(false);
  useEffect(() => () => { stopped.current = true; window.speechSynthesis?.cancel(); player.current?.pause(); }, []);

  /** The reader's own device voice. Used when no voice is set up on the server, and if one fails. */
  function listenOnDevice(from = 0) {
    const engine = window.speechSynthesis;
    if (!engine) { setSpeaking(false); return setError(true); }
    const queue = view.clauses.slice(from).flatMap(
      (c) => (c.num + ". " + c.heading + ". " + c.text).match(/[\s\S]{1,190}(?:\s|$)|[\s\S]{1,190}/g) ?? [],
    );
    function next() {
      const chunk = queue.shift();
      if (!chunk || stopped.current) return setSpeaking(false);
      const speech = new SpeechSynthesisUtterance(chunk);
      speech.lang = "en-GH";
      speech.onend = next;
      speech.onerror = (e) => {
        setSpeaking(false);
        if (!["canceled", "interrupted"].includes(e.error)) setError(true);
      };
      engine.speak(speech);
    }
    next();
  }

  /**
   * The voice set up on the server reads one clause at a time: playback starts quickly, each file is
   * small enough for mobile data, and the next clause is fetched while the current one plays. If any
   * clause fails to load the rest is read by the device voice, so the button never simply stops.
   */
  async function listenAloud() {
    const url = (i: number) => `/bills/${encodeURIComponent(view.slug)}/speech?clause=${encodeURIComponent(view.clauses[i].key)}&v=${encodeURIComponent(view.version)}`;
    const load = async (i: number) => {
      if (i >= view.clauses.length) return null;
      const res = await fetch(url(i));
      if (!res.ok) throw new Error(`clause ${view.clauses[i].key}: ${res.status}`);
      return URL.createObjectURL(await res.blob());
    };
    let href: string | null;
    try { href = await load(0); } catch { return listenOnDevice(0); }
    for (let i = 0; href && !stopped.current; i++) {
      // Fetch the next clause while this one plays, so there is no gap between them.
      const ahead = load(i + 1).catch(() => null);
      try {
        await new Promise<void>((done, fail) => {
          const audio = new Audio(href!);
          player.current = audio;
          audio.onended = () => done();
          audio.onerror = () => fail(new Error("playback failed"));
          audio.play().catch(fail);
        });
      } catch {
        URL.revokeObjectURL(href);
        if (!stopped.current) listenOnDevice(i);
        return;
      }
      URL.revokeObjectURL(href);
      href = await ahead;
    }
    setSpeaking(false);
  }

  function listen() {
    if (speaking) {
      stopped.current = true;
      window.speechSynthesis?.cancel();
      player.current?.pause();
      player.current = null;
      setSpeaking(false);
      return;
    }
    if (!view.clauses.length) return;
    setError(false);
    stopped.current = false;
    setSpeaking(true);
    if (view.speechAvailable) void listenAloud();
    else listenOnDevice(0);
  }
  async function ask() {
    setBusy(true);
    const q = question.trim() || "How does this bill affect " + audience + "?";
    const ai = view.aiAvailable
      ? await consult({ slug: view.slug, question: q, audience, version: view.version }).catch(() => null)
      : null;
    const sources = rankClauses(view.clauses, q, audiences[audience]);
    setResult(
      ai?.length
        ? { label: "AI explanation · Check the quotations before relying on it.", items: ai }
        : {
            label:
              (view.aiAvailable ? "No verified AI response. " : "") +
              "Matching clauses · current version " +
              view.version,
            items: sources.map((c) => ({
              num: c.num,
              answer: c.plain && !c.plain.stale ? c.plain.text : c.heading,
              quote: c.text,
            })),
          },
    );
    setBusy(false);
  }
  return (
    <div className="guide">
      <div className="guide-row">
        <strong>Bill guide</strong>
        <button className="btn" onClick={listen} disabled={!view.clauses.length}
          title={view.speechAvailable ? "Reads the whole bill aloud, a clause at a time" : "Reads the whole bill aloud using your device's own voice"}>
          {speaking ? "Stop audio" : "Listen in English"}
        </button>
        {view.track === "gazetted" && (
          <a href={"/insights?bill=" + encodeURIComponent(view.slug)}>Parliamentary record ↗</a>
        )}
      </div>
      {audioError && <p role="alert">Audio is unavailable on this device.</p>}
      {lang !== "English" &&
        (translations.length ? (
          <section>
            <h3>{lang} · Reviewed summaries</h3>
            {translations.map((t) => (
              <p key={t.key}>
                <button className="btn" onClick={() => select(t.key)}>
                  § {view.clauses.find((c) => c.key === t.key)?.num}
                </button>{" "}
                {t.summary}{" "}
                <a href={t.source}>
                  {t.reviewer} · {t.date}
                </a>
              </p>
            ))}
            English remains authoritative. Only reviewed clauses appear here.
          </section>
        ) : (
          <p>No reviewed {lang} summaries for this version yet. Showing English.</p>
        ))}
      {mine.length > 0 && (
        <details>
          <summary>My contributions · {mine.length}</summary>
          {mine.map((p) => (
            <p key={p.id}>
              <button className="btn" onClick={() => select(p.clauseKey)}>
                {p.mine ? "Submitted" : "Supported"} · {p.clauseKey}
              </button>{" "}
              {PROPOSAL_STATUS_LABEL[p.status] ?? p.status} — {p.reason} {p.reply && <strong>{p.reply}</strong>}
            </p>
          ))}
        </details>
      )}
      {current && (
        <details>
          <summary>Compare gazetted and current text · {changed.length} changed</summary>
          <select
            aria-label="Changed clause"
            className="select"
            value={current.key}
            onChange={(e) => setCompare(e.target.value)}
          >
            {changed.map((c) => (
              <option key={c.key} value={c.key}>
                {c.num}. {c.heading}
              </option>
            ))}
          </select>
          <Diff from={current.gazettedText} to={current.text} />
        </details>
      )}
    </div>
  );
}

export function ImproveReason({
  view,
  clause,
  reason,
  apply,
}: {
  view: BillView;
  clause: string;
  reason: string;
  apply: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  if (!view.aiAvailable) return null;
  return (
    <details className="guide">
      <summary>Improve my reason with AI</summary>
      <p>Only send a reason without personal information. OpenAI receives your reason and this clause.</p>
      <button
        className="btn"
        disabled={busy || reason.trim().length < 3 || reason.length > 1000}
        onClick={async () => {
          setBusy(true);
          const items = await consult({
            slug: view.slug,
            version: view.version,
            question: reason,
            audience: "Everyone",
            clause,
          }).catch(() => null);
          setDraft(items?.[0]?.answer ?? "Unavailable");
          setBusy(false);
        }}
      >
        {busy ? "Writing…" : "Suggest wording"}
      </button>
      {draft && (
        <p>
          {draft}{" "}
          {draft !== "Unavailable" && (
            <button
              className="btn"
              onClick={() => {
                apply(draft);
                setDraft("");
              }}
            >
              Use suggestion
            </button>
          )}
        </p>
      )}
    </details>
  );
}

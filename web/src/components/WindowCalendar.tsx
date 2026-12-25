"use client";
import { useMemo, useState } from "react";
import { addDays, closeRange, daysBetween, windowLimits, windowProblem, ymd, type WindowContext } from "@/lib/input-window";

const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const long = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
const addMonths = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n, 1); return ymd(d); };

/**
 * Pick a public input window on a calendar. Days that would break the rules (before the Gazette, in the past,
 * too short or too long, after the first reading) cannot be chosen, and the reason is shown on hover.
 */
export function WindowCalendar({ opens, closes, onChange, ctx }: { opens: string; closes: string; onChange: (opens: string, closes: string) => void; ctx: WindowContext }) {
  const l = useMemo(() => windowLimits(ctx), [ctx]);
  // Choose the start first, then the end. A fixed start (window already open) skips straight to the end.
  const [phase, setPhase] = useState<"start" | "end">(l.openFixed || (opens && !closes) ? "end" : "start");
  const [hover, setHover] = useState<string | null>(null);
  const anchor = opens || l.openFrom || ctx.today || ymd(new Date());
  const [view, setView] = useState(monthStart(anchor));
  const start = l.openFixed ?? opens;
  const range = start ? closeRange(start, l) : null;

  const canOpen = (d: string) => {
    if (l.openFixed) return d === l.openFixed;
    if (l.openFrom && d < l.openFrom) return false;
    if (l.openTo && d > l.openTo) return false;
    const r = closeRange(d, l);
    return r.from <= r.to;
  };
  const canClose = (d: string) => !!range && d >= range.from && d <= range.to;
  const why = (d: string) => {
    if (phase === "start" && !l.openFixed) {
      if (ctx.gazettedAt && d < ctx.gazettedAt) return "Before the Gazette date";
      if (l.openFrom && d < l.openFrom) return "In the past";
      if (l.openTo && d > l.openTo) return `Too close to the first reading to leave ${l.minDays} days`;
      return "";
    }
    if (!range) return "";
    if (d <= start) return "Before the window opens";
    if (d < range.from) return l.closeFrom && d < l.closeFrom ? "In the past" : `Shorter than ${l.minDays} days`;
    if (l.closeBy && d > l.closeBy) return "After the first reading";
    if (d > range.to) return `Longer than ${l.maxDays} days`;
    return "";
  };
  const pick = (d: string) => {
    if (phase === "start" && !l.openFixed) {
      if (!canOpen(d)) return;
      const keep = closes && closes > d && !windowProblem(d, closes, ctx);
      onChange(d, keep ? closes : "");
      setPhase("end");
      return;
    }
    if (!canClose(d)) return;
    onChange(start, d);
    if (!l.openFixed) setPhase("start");
  };
  const preset = (n: number | "first") => {
    const s = start || (l.openFrom && canOpen(l.openFrom) ? l.openFrom : null);
    if (!s) return;
    const r = closeRange(s, l);
    const target = n === "first" ? r.to : addDays(s, n);
    const end = target < r.from ? r.from : target > r.to ? r.to : target;
    onChange(s, end);
    if (!l.openFixed) setPhase("start");
    setView(monthStart(s));
  };

  const month = (m: string) => {
    const first = new Date(`${m}T00:00:00Z`);
    const lead = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const end = phase === "end" && hover && canClose(hover) ? hover : closes;
    return (
      <div className="wc-month" key={m}>
        <div className="wc-mname">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</div>
        <div className="wc-grid" role="grid">
          {WEEK.map((w) => <span key={w} className="wc-wd">{w}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const d = addDays(m, i);
            const ok = phase === "start" && !l.openFixed ? canOpen(d) : canClose(d);
            const inRange = start && end && d > start && d < end;
            const cls = ["wc-day", ok ? "" : "off", d === start ? "s" : "", d === end ? "e" : "", inRange ? "in" : "", d === ctx.today ? "today" : "", d === ctx.gazettedAt ? "gz" : "", d === l.closeBy ? "fr" : ""].filter(Boolean).join(" ");
            return (
              <button key={d} type="button" className={cls} disabled={!ok} title={ok ? long(d) : `${long(d)}: ${why(d)}`} aria-label={`${long(d)}${ok ? "" : `, not available: ${why(d)}`}`}
                aria-pressed={d === start || d === end} onClick={() => pick(d)} onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}>{i + 1}</button>
            );
          })}
        </div>
      </div>
    );
  };

  const len = start && closes ? daysBetween(start, closes) : null;
  return (
    <div className="wc">
      <div className="wc-top">
        <div className="wc-step">
          <button type="button" className={phase === "start" && !l.openFixed ? "on" : ""} disabled={!!l.openFixed} onClick={() => setPhase("start")}><span>Opens</span><b>{start ? long(start) : "Choose a day"}</b></button>
          <i aria-hidden>→</i>
          <button type="button" className={phase === "end" ? "on" : ""} disabled={!start} onClick={() => setPhase("end")}><span>Closes</span><b>{closes ? long(closes) : "Choose a day"}</b></button>
        </div>
        <div className="wc-presets" aria-label="Quick lengths">
          {[14, 21, 28].map((n) => <button key={n} type="button" onClick={() => preset(n)} disabled={!start && !(l.openFrom && canOpen(l.openFrom))}>{n} days</button>)}
          {l.closeBy && <button type="button" onClick={() => preset("first")}>Until first reading</button>}
        </div>
      </div>
      <div className="wc-nav">
        <button type="button" aria-label="Earlier months" onClick={() => setView(addMonths(view, -1))}>‹</button>
        <span className="wc-hint">{l.openFixed ? "Public input is already open: choose a new closing day." : phase === "start" ? "Choose the day public input opens." : "Now choose the day it closes."}</span>
        <button type="button" aria-label="Later months" onClick={() => setView(addMonths(view, 1))}>›</button>
      </div>
      <div className="wc-months">{month(view)}{month(addMonths(view, 1))}</div>
      <div className="wc-foot">
        <span className="wc-key"><i className="gz" /> Gazette <i className="today" /> Today {l.closeBy && <><i className="fr" /> First reading</>}</span>
        <span className="wc-sum">{len !== null ? <><b>{len} days</b> of public input · {l.minDays}–{l.maxDays} allowed{ctx.urgent ? " (certified urgent)" : ""}</> : `Windows run ${l.minDays} to ${l.maxDays} days${ctx.urgent ? " (certified urgent)" : ""}.`}</span>
      </div>
    </div>
  );
}

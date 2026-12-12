"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACTIVITY_KINDS, ACTIVITY_LABEL, describeCounts, levelOf, levelThresholds, parseDay, total, weekColumns, type DayCounts,
} from "@/lib/activity-grid";
import s from "./ActivityHeatmap.module.css";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const fmt = (n: number) => n.toLocaleString("en-GB");
const longDate = (d: string) => parseDay(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (d: string) => parseDay(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

function cellLabel(day: string, c: DayCounts | undefined) {
  const n = total(c);
  return `${n ? plural(n, "contribution", "contributions") : "No contributions"} on ${longDate(day)}${n ? `: ${describeCounts(c)}` : ""}`;
}

/**
 * GitHub-style contribution calendar. One tab stop; arrow keys move a day (up/down) or a week (left/right),
 * Home/End jump to the ends. Hover or focus shows a tooltip; every cell also carries the same text as its
 * accessible name, so nothing depends on colour alone. A table view gives the monthly totals.
 */
export function ActivityHeatmap({ from, to, days }: { from: string; to: string; days: Record<string, DayCounts> }) {
  const cols = useMemo(() => weekColumns(from, to), [from, to]);
  const order = useMemo(() => cols.flat().filter((d): d is string => !!d), [cols]);
  const thresholds = useMemo(() => levelThresholds(order.map((d) => total(days[d]))), [order, days]);
  const [focus, setFocus] = useState(order[order.length - 1]);
  const [tip, setTip] = useState<{ day: string; x: number; y: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => { setFocus(order[order.length - 1]); setTip(null); }, [order]);
  // Start scrolled to the most recent weeks on narrow screens.
  useEffect(() => { const el = scroller.current; if (el) el.scrollLeft = el.scrollWidth; }, [from, to]);

  const months = useMemo(() => {
    const out: { col: number; label: string }[] = [];
    cols.forEach((col, i) => {
      const first = col.find((d) => d && (d.endsWith("-01") || d === from));
      if (first) {
        const m = MONTHS[Number(first.slice(5, 7)) - 1];
        // Skip a label squeezed against the next month's (as GitHub does for a part month at the start).
        if (first === from && !first.endsWith("-01") && Number(first.slice(8)) > 24) return;
        out.push({ col: i, label: m });
      }
    });
    return out;
  }, [cols, from]);

  const sum = order.reduce((n, d) => n + total(days[d]), 0);
  const byKind = ACTIVITY_KINDS.map((_, i) => order.reduce((n, d) => n + (days[d]?.[i] ?? 0), 0));
  const byMonth = useMemo(() => {
    const m = new Map<string, DayCounts>();
    for (const d of order) {
      const k = d.slice(0, 7);
      const c = days[d] ?? [0, 0, 0];
      const acc = m.get(k) ?? [0, 0, 0];
      m.set(k, [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]]);
    }
    return [...m.entries()];
  }, [order, days]);

  const show = (day: string) => {
    const el = cells.current.get(day);
    const box = scroller.current;
    if (!el || !box) return;
    setTip({ day, x: el.offsetLeft - box.scrollLeft + el.offsetWidth / 2, y: el.offsetTop });
  };
  const move = (day: string) => {
    setFocus(day);
    const el = cells.current.get(day);
    el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    show(day);
  };
  const onKey = (e: React.KeyboardEvent, day: string) => {
    const i = order.indexOf(day);
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
    let next: number | null = step !== undefined ? i + step : e.key === "Home" ? 0 : e.key === "End" ? order.length - 1 : null;
    if (e.key === "Escape") { setTip(null); return; }
    if (next === null) return;
    e.preventDefault();
    next = Math.max(0, Math.min(order.length - 1, next));
    move(order[next]);
  };

  return (
    <div className={s.wrap}>
      <h2 className={s.title}>{plural(sum, "contribution", "contributions")} {from.endsWith("-01-01") ? `in ${from.slice(0, 4)}` : "in the last year"}</h2>
      <div className={`card ${s.card}`}>
        <div className={s.scroller} ref={scroller} onScroll={() => setTip(null)}>
          <div className={s.grid} style={{ gridTemplateColumns: `28px repeat(${cols.length}, var(--cell))` }}
            role="grid" aria-label="Contributions by day. Use the arrow keys to move between days." onMouseLeave={() => setTip(null)}>
            <div role="row" className={s.rowContents}>
              <div className={s.corner} aria-hidden />
              {cols.map((_, i) => {
                const m = months.find((x) => x.col === i);
                return <div key={i} className={s.month} aria-hidden>{m?.label ?? ""}</div>;
              })}
            </div>
            {WEEKDAYS.map((wd, r) => (
              <div role="row" className={s.rowContents} key={wd}>
                <div className={s.weekday} aria-hidden>{r % 2 ? wd.slice(0, 3) : ""}</div>
                {cols.map((col, c) => {
                  const day = col[r];
                  if (!day) return <div key={c} className={s.blank} role="presentation" />;
                  const counts = days[day];
                  return (
                    <div key={c} role="gridcell" tabIndex={day === focus ? 0 : -1} aria-label={cellLabel(day, counts)}
                      ref={(el) => { if (el) cells.current.set(day, el); else cells.current.delete(day); }}
                      className={s.cell} data-level={levelOf(total(counts), thresholds)}
                      onMouseEnter={() => show(day)} onFocus={() => { setFocus(day); show(day); }} onBlur={() => setTip(null)}
                      onKeyDown={(e) => onKey(e, day)} />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {tip && (
          <div className={s.tip} style={{ left: tip.x, top: tip.y }} aria-hidden>
            <b>{total(days[tip.day]) ? plural(total(days[tip.day]), "contribution", "contributions") : "No contributions"}</b> on {shortDate(tip.day)}
            {total(days[tip.day]) > 0 && <div className={s.tipSub}>{describeCounts(days[tip.day])}</div>}
          </div>
        )}
        <div className={s.foot}>
          <details className={s.how}>
            <summary>How we count contributions</summary>
            <p>A day counts each published proposal, each endorsement of a published proposal, and each change request the Merge Panel has decided, on bills before Parliament. Proposals that are held for review, sent back or removed by a moderator are not counted, and neither is work on drafts that are not yet public. Only daily totals are shown here, never what was written. Days run on Ghana time (GMT).</p>
          </details>
          <div className={s.legend} aria-hidden>
            <span>Less</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} className={s.cell} data-level={l} />)}<span>More</span>
          </div>
        </div>
      </div>
      <div className={s.kinds}>
        {ACTIVITY_KINDS.map((k, i) => (
          <div key={k}><b>{fmt(byKind[i])}</b> <span className="muted">{ACTIVITY_LABEL[k][byKind[i] === 1 ? 0 : 1]}</span></div>
        ))}
      </div>
      <details className={s.table}>
        <summary>Show as a table</summary>
        <table>
          <caption className="sr">Contributions by month</caption>
          <thead><tr><th scope="col">Month</th>{ACTIVITY_KINDS.map((k) => <th scope="col" key={k}>{ACTIVITY_LABEL[k][1].replace(/^./, (c) => c.toUpperCase())}</th>)}<th scope="col">Total</th></tr></thead>
          <tbody>
            {byMonth.map(([m, c]) => (
              <tr key={m}><th scope="row">{MONTHS[Number(m.slice(5)) - 1]} {m.slice(0, 4)}</th>{c.map((n, i) => <td key={i}>{fmt(n)}</td>)}<td><b>{fmt(total(c))}</b></td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Icon, type IconName } from "@/components/Icon";

export interface MenuItem { key: string; label: string; hint?: string; icon?: IconName; on?: boolean; disabled?: boolean; danger?: boolean; run: () => void }
export type MenuSection = MenuItem[];
/** What the card shows about the clause at the top. */
export interface MenuClause { num: number; heading: string; total: number; split: { support: number; unsure: number; oppose: number } | null; note?: string }
/** The three vote choices, shown side by side. */
export interface MenuVote { key: string; label: string; on: boolean; disabled: boolean; run: () => void }

/**
 * A small context menu at a screen position. Opens on right-click (or the keyboard's menu key, or
 * Shift+F10) on a clause, and on a long press on touch screens. Arrow keys move, Enter picks, Escape
 * or a click elsewhere closes, and focus goes back to the clause.
 */
export function ClauseMenu({ x, y, title, clause, votes, voteNote, sections, onClose }: { x: number; y: number; title: string; clause: MenuClause; votes: MenuVote[]; voteNote?: string; sections: MenuSection[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) });
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [x, y]);

  useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const close = () => onClose();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("contextmenu", away, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("contextmenu", away, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); onClose(); }
    else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && (document.activeElement as HTMLElement)?.closest(".cc-votes")) {
      e.preventDefault(); items[(i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length]?.focus();
    }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
  };

  const [main, ...rest] = sections.filter((x) => x.length);
  const foot = rest.flat();
  const share = (n: number) => (clause.split && clause.total ? Math.round((n / clause.total) * 100) : 0);
  const pick = (it: { disabled?: boolean; run: () => void }) => { if (it.disabled) return; onClose(); it.run(); };
  const GLYPH: Record<string, string> = { support: "✓", unsure: "?", oppose: "✕" };
  return (
    <div ref={ref} className="ctx-menu cc" role="menu" aria-label={title} style={{ left: pos.left, top: pos.top }} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      <header className="cc-head">
        <span className="cc-num">Clause {clause.num}</span>
        <b className="cc-title">{clause.heading}</b>
        {clause.split ? (
          <>
            <span className="cc-bar" aria-hidden><i className="s" style={{ flex: clause.split.support }} /><i className="u" style={{ flex: clause.split.unsure }} /><i className="o" style={{ flex: clause.split.oppose }} /></span>
            <span className="cc-stat">{share(clause.split.support)}% support · {share(clause.split.oppose)}% oppose · {clause.total.toLocaleString("en-GB")} verified votes</span>
          </>
        ) : <span className="cc-stat">{clause.note ?? (clause.total ? `${clause.total} votes so far` : "No votes yet")}</span>}
      </header>
      <div className="cc-sec">
        <span className="cc-k">Your vote{voteNote ? <em> · {voteNote}</em> : null}</span>
        <div className="cc-votes" role="group" aria-label="Your vote">
          {votes.map((v) => (
            <button key={v.key} type="button" role="menuitemradio" aria-checked={v.on} className={`cc-vote ${v.key}${v.on ? " on" : ""}`} disabled={v.disabled} onClick={() => pick(v)} title={v.on ? "Click again to remove your vote" : undefined}>
              <span aria-hidden>{GLYPH[v.key] ?? ""}</span>{v.label}
            </button>
          ))}
        </div>
      </div>
      {main && (
        <div className="cc-sec cc-list" role="group">
          {main.map((it) => (
            <button key={it.key} type="button" role={it.on === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.on === undefined ? undefined : it.on}
              className={`cc-item${it.on ? " on" : ""}${it.danger ? " danger" : ""}`} disabled={it.disabled} onClick={() => pick(it)}>
              <span className="cc-ico" aria-hidden>{it.icon && <Icon name={it.icon} size={15} />}</span>
              <span className="cc-lbl">{it.label}</span>
              {it.on !== undefined ? <span className={`cc-switch${it.on ? " on" : ""}`} aria-hidden><i /></span> : it.hint ? <span className="cc-hint">{it.hint}</span> : <span className="cc-go" aria-hidden>→</span>}
            </button>
          ))}
        </div>
      )}
      {foot.length > 0 && (
        <div className="cc-foot" role="group">
          {foot.map((it) => <button key={it.key} type="button" role="menuitem" className="cc-mini" disabled={it.disabled} onClick={() => pick(it)}>{it.icon && <Icon name={it.icon} size={13} />}{it.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Long-press handlers for touch screens: fires after 500 ms without much movement. */
export function useLongPress(onLong: (x: number, y: number, key: string) => void) {
  const t = useRef<{ timer: number; x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => { if (t.current) { window.clearTimeout(t.current.timer); t.current = null; } };
  return (key: string) => ({
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      cancel();
      fired.current = false;
      t.current = { x: p.clientX, y: p.clientY, timer: window.setTimeout(() => { if (t.current) { fired.current = true; onLong(t.current.x, t.current.y, key); navigator.vibrate?.(15); } t.current = null; }, 500) };
    },
    onTouchMove: (e: React.TouchEvent) => {
      const p = e.touches[0];
      if (t.current && Math.hypot(p.clientX - t.current.x, p.clientY - t.current.y) > 10) cancel();
    },
    // After a long press, stop the tap that follows from also selecting the clause.
    onTouchEnd: (e: React.TouchEvent) => { cancel(); if (fired.current) { e.preventDefault(); fired.current = false; } },
    onTouchCancel: cancel,
  });
}

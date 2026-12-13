"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface MenuItem { key: string; label: string; hint?: string; emoji?: string; on?: boolean; disabled?: boolean; danger?: boolean; run: () => void }
export type MenuSection = MenuItem[];

/**
 * A small context menu at a screen position. Opens on right-click (or the keyboard's menu key, or
 * Shift+F10) on a clause, and on a long press on touch screens. Arrow keys move, Enter picks, Escape
 * or a click elsewhere closes, and focus goes back to the clause.
 */
export function ClauseMenu({ x, y, title, sections, onClose }: { x: number; y: number; title: string; sections: MenuSection[]; onClose: () => void }) {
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
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
  };

  return (
    <div ref={ref} className="ctx-menu" role="menu" aria-label={title} style={{ left: pos.left, top: pos.top }} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-title">{title}</div>
      {sections.filter((s) => s.length).map((s, si) => (
        <div key={si} className="ctx-sec" role="group">
          {s.map((it) => (
            <button key={it.key} type="button" role={it.on === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.on === undefined ? undefined : it.on}
              className={`ctx-item ${it.on ? "on" : ""} ${it.danger ? "danger" : ""}`} disabled={it.disabled}
              onClick={() => { onClose(); it.run(); }}>
              <span className="ctx-emo" aria-hidden="true">{it.emoji ?? ""}</span>
              <span className="ctx-lbl">{it.label}</span>
              {it.on && <span className="ctx-check" aria-hidden="true">✓</span>}
              {it.hint && <span className="ctx-hint">{it.hint}</span>}
            </button>
          ))}
        </div>
      ))}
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

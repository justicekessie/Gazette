/** Shared building blocks for the officials' desks: a headline, figures, and "Needs you now". */
import type { ReactNode } from "react";

export type Figure = { n: ReactNode; label: string; tone?: "red" | "gold" | "green" };

export function DeskHead({ kicker, title, figures = [], aside }: { kicker: ReactNode; title: ReactNode; figures?: Figure[]; aside?: ReactNode }) {
  return (
    <header className="desk-head">
      <div>
        <div className="kicker">{kicker}</div>
        <h1>{title}</h1>
      </div>
      {figures.length > 0 && (
        <dl className="figures">
          {figures.map((f) => <div key={f.label} className={f.tone ?? ""}><dt>{f.label}</dt><dd>{f.n}</dd></div>)}
        </dl>
      )}
      {aside && <div className="desk-aside">{aside}</div>}
    </header>
  );
}

export type Need = { id: string; tone: "red" | "gold" | "green" | "ink"; kind: string; age?: string; title: ReactNode; body?: ReactNode; actions?: ReactNode };

export function Needs({ items, empty = "Nothing needs you right now.", title = "Needs you now" }: { items: Need[]; empty?: string; title?: string }) {
  return (
    <section className="needs" aria-label={title}>
      <h2 className="eyebrow">{title}{items.length > 0 && <span className="eyebrow-n">{items.length}</span>}</h2>
      {items.length ? items.map((n) => (
        <article key={n.id} className={`need ${n.tone}`}>
          <div className="need-top"><span>{n.kind}</span>{n.age && <span>{n.age}</span>}</div>
          <h3>{n.title}</h3>
          {n.body && <div className="need-body">{n.body}</div>}
          {n.actions && <div className="need-actions">{n.actions}</div>}
        </article>
      )) : <p className="need-empty">{empty}</p>}
    </section>
  );
}

export function Panel({ title, sub, action, dark, tone, children, className = "" }: { title?: ReactNode; sub?: ReactNode; action?: ReactNode; dark?: boolean; tone?: "red" | "gold"; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${dark ? "dark" : ""} ${tone ?? ""} ${className}`}>
      {(title || action) && <div className="panel-head"><div>{title && <h2 className="eyebrow">{title}</h2>}{sub && <p className="panel-sub">{sub}</p>}</div>{action}</div>}
      {children}
    </section>
  );
}

/** "3 days", "5 hours", "today" — how long something has waited. */
export function age(from: Date | string, now = new Date()): string {
  const ms = now.getTime() - new Date(from).getTime();
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return "just now";
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

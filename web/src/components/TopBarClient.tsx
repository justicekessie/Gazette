"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/actions";

/**
 * Pages saved for offline reading carry the top bar, which names whoever was signed in. Drop them on
 * the way out, so the next person to pick up a shared phone cannot read the last one's name.
 */
function forgetSavedPages() {
  navigator.serviceWorker?.controller?.postMessage({ type: "forget-pages" });
}
import { Icon, type IconName } from "./Icon";

type L = { href: string; label: string; icon: IconName; match: string[]; count?: number };

/** Pages where officials work. On these the header turns into the dark desk bar. */
export const DESK_PATHS = ["/drafts", "/drafting", "/import", "/clerk", "/merge", "/speaker", "/dashboard", "/business", "/moderation", "/admin", "/audit"];
export const isDeskPath = (path: string) => DESK_PATHS.some((p) => path === p || path.startsWith(p + "/"));

export function Header({ children }: { children: React.ReactNode }) {
  const desk = isDeskPath(usePathname());
  return <header className={`top ${desk ? "desk" : ""}`}>{children}</header>;
}

export function NavLinks({ links, desks }: { links: L[]; desks: L[] }) {
  const path = usePathname();
  const desk = isDeskPath(path);
  const hits = (l: L) => l.match.filter((m) => (m === "/" ? path === "/" : path === m || path.startsWith(m + "/") || (m !== "/bills" && path.startsWith(m))));
  const shown = desk ? desks : links;
  // Only the most specific match is active: /clerk/sittings lights "Sittings", not also "Clerk's Office".
  const best = Math.max(0, ...shown.flatMap((l) => hits(l).map((m) => m.length)));
  const active = (l: L) => best > 0 && hits(l).some((m) => m.length === best);
  return (
    <nav className="nav" aria-label={desk ? "Desks" : "Main"}>
      {desk && <span className="nav-label" aria-hidden>Desks</span>}
      {shown.map((l) => (
        <Link key={l.href} href={l.href} className={active(l) ? "on" : ""} aria-current={active(l) ? "page" : undefined}>
          {l.label}{l.count ? <span className="count">{l.count}</span> : null}
        </Link>
      ))}
      {desk
        ? <Link href="/" className="nav-switch">Public site</Link>
        : desks.length > 0 && <Link href={desks[0].href} className="nav-switch">Your desks{desks.reduce((n, d) => n + (d.count ?? 0), 0) ? <span className="count">{desks.reduce((n, d) => n + (d.count ?? 0), 0)}</span> : null}</Link>}
    </nav>
  );
}

const ROLE_LABEL: Record<string, string> = { citizen: "Citizen", clerk: "Office of the Clerk", speaker: "Speaker & leadership", leader: "House leadership", moderator: "Moderator", admin: "Administrator" };

export function UserMenu({ initials, name, label, role, verified, profileHref }: { initials: string; name: string; label: string; role: string; verified: boolean; profileHref: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return (
    <div className="user-menu" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Account"><span className="avatar">{initials}</span></button>
      {open && (
        <div className="user-pop">
          <div className="who">{name}</div>
          <div className="muted">{ROLE_LABEL[role] ?? role}{role === "citizen" && (verified ? " · Identity verified" : " · Identity not verified")}</div>
          <div className="faint" style={{ marginTop: 6 }}>Shown publicly as: {label}</div>
          <hr />
          <Link href={profileHref} style={{ display: "block", marginBottom: 8 }} onClick={() => setOpen(false)}>My contribution activity</Link>
          <Link href="/notifications" style={{ display: "block", marginBottom: 8 }} onClick={() => setOpen(false)}>Notifications</Link>
          <Link href="/account" style={{ display: "block", marginBottom: 8 }} onClick={() => setOpen(false)}>Account and privacy</Link>
          {["admin", "clerk", "speaker"].includes(role) && <Link href="/audit" style={{ display: "block", marginBottom: 8 }} onClick={() => setOpen(false)}>Audit log</Link>}
          <form action={signOut} onSubmit={forgetSavedPages}><button className="signout" type="submit"><Icon name="arrow" size={14} /> Sign out</button></form>
        </div>
      )}
    </div>
  );
}

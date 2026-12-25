"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/actions";
import { Icon, type IconName } from "./Icon";

type L = { href: string; label: string; icon: IconName; match: string[]; count?: number };

export function NavLinks({ links }: { links: L[] }) {
  const path = usePathname();
  const active = (l: L) => l.match.some((m) => (m === "/" ? path === "/" : path.startsWith(m)));
  return (
    <nav className="nav" aria-label="Main">
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={active(l) ? "on" : ""}>
          <Icon name={l.icon} />{l.label}{l.count ? <span className="count">{l.count}</span> : null}
        </Link>
      ))}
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
          <form action={signOut}><button className="signout" type="submit"><Icon name="arrow" size={14} /> Sign out</button></form>
        </div>
      )}
    </div>
  );
}

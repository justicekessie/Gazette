"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadNotifications, readAllNotifications, readNotification } from "@/app/actions";
import { Icon } from "./Icon";

type Item = { id: string; title: string; body: string; link: string; read: boolean; createdAt: string };

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<Item[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const r = await loadNotifications();
    if (r.ok) { setUnread(r.data.unread); setItems(r.data.items); }
  }, []);

  useEffect(() => { setUnread(initialUnread); }, [initialUnread]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 60_000);
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", close);
    return () => { clearInterval(t); document.removeEventListener("click", close); };
  }, [refresh]);

  const toggle = () => { const next = !open; setOpen(next); if (next) refresh(); };
  const go = async (n: Item) => {
    setOpen(false);
    if (!n.read) { await readNotification(n.id); setUnread((u) => Math.max(0, u - 1)); }
    router.push(n.link);
  };
  const readAll = async () => { await readAllNotifications(); setUnread(0); setItems((xs) => xs?.map((x) => ({ ...x, read: true })) ?? null); };

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button className="icon-btn" onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open}>
        <Icon name="bell" size={18} />
        {unread > 0 && <span className="bell-count">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="notif" role="dialog" aria-label="Notifications">
          <div className="row" style={{ padding: "6px 10px 8px" }}>
            <b>Notifications</b><span className="spacer" />
            {unread > 0 && <button className="linkish" onClick={readAll}>Mark all as read</button>}
          </div>
          {items === null ? <div className="n-item muted"><span className="spinner" /> Loading…</div>
            : items.length === 0 ? <div className="n-item muted">Nothing yet. Follow a bill or make a proposal and updates will appear here.</div>
            : items.map((n) => (
              <button key={n.id} className={`n-item ${n.read ? "" : "unread"}`} onClick={() => go(n)}>
                <span className="n-dot" aria-hidden="true" />
                <div style={{ flex: 1, textAlign: "left" }}><b>{n.title}</b><div className="muted n-body">{n.body}</div></div>
                <span className="faint" style={{ fontSize: 11.5 }}>{ago(n.createdAt)}</span>
              </button>
            ))}
          <Link href="/notifications" className="n-all" onClick={() => setOpen(false)}>See all notifications</Link>
        </div>
      )}
    </div>
  );
}

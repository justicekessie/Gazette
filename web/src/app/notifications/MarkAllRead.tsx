"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { readAllNotifications } from "@/app/actions";

export function MarkAllRead() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <button className="btn sm" disabled={pending} onClick={() => start(async () => { await readAllNotifications(); router.refresh(); })}>Mark all as read</button>;
}

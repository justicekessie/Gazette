"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { unsubscribeEmailAction } from "@/app/actions";

export function Unsubscribe({ u, t }: { u: string; t: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState<boolean | null>(null);
  if (done) return <p>Done. You will get no more emails from Ghazette, and we have deleted your address. Your notifications are still on the site, and you can add an address again in <Link href="/account#email">your account</Link>.</p>;
  return (
    <>
      <p>This stops all Ghazette emails and deletes your address from our records.</p>
      {done === false && <div className="err" role="alert">This link is out of date. Check <Link href="/account#email">your account</Link>.</div>}
      <button className="btn primary" disabled={pending} onClick={() => start(async () => setDone(await unsubscribeEmailAction(u, t)))}>Unsubscribe</button>
    </>
  );
}

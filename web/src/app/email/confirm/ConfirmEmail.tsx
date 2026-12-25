"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { confirmEmailAction } from "@/app/actions";

export function ConfirmEmail({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<"idle" | "done" | "invalid" | "expired">("idle");
  if (state === "done") return <p>Your email is confirmed. Choose what you get and how often in <Link href="/account#email">your account</Link>.</p>;
  if (state === "expired") return <p>This link has expired. Ask for a new one in <Link href="/account#email">your account</Link>.</p>;
  if (state === "invalid") return <p>This link is not valid any more (it may have been used already). Check <Link href="/account#email">your account</Link>.</p>;
  return (
    <>
      <p>Press the button to start getting Ghazette notifications at this address.</p>
      <button className="btn primary" disabled={pending} onClick={() => start(async () => setState(await confirmEmailAction(token)))}>Confirm my email</button>
    </>
  );
}

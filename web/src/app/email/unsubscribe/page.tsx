import Link from "next/link";
import type { Metadata } from "next";
import { unsubscribeLinkValid } from "@/lib/services/email";
import { Unsubscribe } from "./Unsubscribe";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * The footer link in every email. One press, no sign-in. (Mail apps that support RFC 8058 unsubscribe
 * in one click from the email itself, through /api/email/unsubscribe.)
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ u?: string; t?: string }> }) {
  const { u = "", t = "" } = await searchParams;
  const valid = await unsubscribeLinkValid(u, t);
  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <h1>Unsubscribe from Ghazette emails</h1>
      {valid
        ? <Unsubscribe u={u} t={t} />
        : <p>You are already unsubscribed, or this link is out of date. You can check your email settings in <Link href="/account#email">your account</Link>.</p>}
    </div>
  );
}

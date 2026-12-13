import Link from "next/link";
import type { Metadata } from "next";
import { ConfirmEmail } from "./ConfirmEmail";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * The link in the confirmation email. Confirming takes a button press (a POST), not just opening the
 * page, because mail scanners open links in emails on their own.
 */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <h1>Confirm your email</h1>
      {token ? <ConfirmEmail token={token} /> : <p>This link is incomplete. Add your address again in <Link href="/account#email">your account</Link>.</p>}
    </div>
  );
}

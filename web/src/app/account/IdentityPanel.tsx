"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmIdentityCheck, startIdentityCheck } from "@/app/actions";

/** Verify the signed-in account with a Ghana Card. Votes and support count only for verified accounts. */
export function IdentityPanel({ verified, available, demo, next }: { verified: boolean; available: boolean; demo: boolean; next: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [card, setCard] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<{ id: string; devCode?: string } | null>(null);

  const send = () => start(async () => {
    setError("");
    const r = await startIdentityCheck(card, phone);
    if (!r.ok) return setError(r.error);
    setCode("");
    setChallenge({ id: r.data.challengeId, devCode: r.data.devCode });
  });
  const confirm = () => start(async () => {
    setError("");
    const r = await confirmIdentityCheck(challenge!.id, code);
    if (!r.ok) return setError(r.error);
    setChallenge(null);
    router.refresh();
  });

  return (
    <section id="identity" className="card" style={{ padding: 16, marginTop: 16, scrollMarginTop: 80 }}>
      <h2 style={{ marginTop: 0 }}>Identity {verified ? <span className="pill green">Verified</span> : <span className="pill gold">Not verified</span>}</h2>
      {verified ? (
        <p className="muted" style={{ margin: 0 }}>Your votes and support are counted. {next && <Link href={next}>Back to the bill</Link>}</p>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Verify with your Ghana Card to vote on clauses and support proposals. This keeps results to one vote per person. You can propose changes and reply without it.</p>
          {!available ? (
            <p style={{ margin: 0 }}>Identity checks are not available on this site yet, so voting and support are closed to this account for now.</p>
          ) : challenge ? (
            <form className="field" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
              {challenge.devCode && <p style={{ margin: 0 }}>Demo: no text is sent. Your code is <b>{challenge.devCode}</b>.</p>}
              <label htmlFor="id-code">6-digit code{challenge.devCode ? "" : " sent to your phone"}</label>
              <input id="id-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
              <div className="row" style={{ gap: 8, marginTop: 12 }}>
                <button className="btn primary sm" disabled={pending || code.trim().length !== 6}>Verify</button>
                <button type="button" className="btn sm" disabled={pending} onClick={() => { setChallenge(null); setError(""); }}>Start again</button>
              </div>
            </form>
          ) : (
            <form className="field" onSubmit={(e) => { e.preventDefault(); send(); }}>
              {demo && <p style={{ margin: 0 }}>Demo: the check is simulated. Use a made-up number, not your real card.</p>}
              <label htmlFor="id-card">Ghana Card number</label>
              <input id="id-card" type="text" autoComplete="off" placeholder="GHA-123456789-0" maxLength={15} required value={card} onChange={(e) => setCard(e.target.value)} />
              <label htmlFor="id-phone">Mobile number</label>
              <input id="id-phone" type="text" inputMode="tel" autoComplete="tel" placeholder="024 000 0000" maxLength={24} required value={phone} onChange={(e) => setPhone(e.target.value)} />
              <div className="row" style={{ marginTop: 12 }}><button className="btn primary sm" disabled={pending}>Send code</button></div>
            </form>
          )}
          {error && <div className="err" role="alert">{error}</div>}
        </>
      )}
    </section>
  );
}

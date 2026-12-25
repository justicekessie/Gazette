"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeEmailAction, resendEmailConfirmation, saveEmailPreferences, setEmailAction } from "@/app/actions";

type Category = { key: string; label: string };
type Props = {
  enabled: boolean;
  address: string | null;
  verified: boolean;
  frequency: string;
  categories: string[];
  allCategories: Category[];
};

export function EmailSettings({ enabled, address, verified, frequency, categories, allCategories }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [input, setInput] = useState("");
  const [consent, setConsent] = useState(false);
  const [changing, setChanging] = useState(false);
  const [freq, setFreq] = useState(frequency);
  const [cats, setCats] = useState<string[]>(categories);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string, after?: () => void) => start(async () => {
    setError(""); setNote("");
    const r = await fn();
    if (!r.ok) return setError(r.error ?? "Something went wrong.");
    if (done) setNote(done);
    after?.();
    router.refresh();
  });

  const dirty = freq !== frequency || cats.slice().sort().join() !== categories.slice().sort().join();

  return (
    <section id="email" className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>Email notifications</h2>
      {!enabled ? (
        <p className="muted" style={{ margin: 0 }}>Email notifications are not switched on for this site yet. Your <Link href="/notifications">notifications</Link> are still here on the site.</p>
      ) : (
        <>
          {error && <div className="err" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
          {note && <div role="status" className="muted" style={{ marginBottom: 10 }}>{note}</div>}

          {address && !changing ? (
            <p style={{ marginTop: 0 }}>
              Emails go to <b>{address}</b>{" "}
              {verified ? <span className="pill green">Confirmed</span> : <span className="pill gold">Waiting for you to confirm</span>}
            </p>
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0 }}>Optional. Get an email when a bill you follow moves, someone replies to you, your proposal is decided, or public input on a bill you follow is about to close.</p>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <input type="email" autoComplete="email" placeholder="you@example.com" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Email address" style={{ minWidth: 240 }} />
              </div>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 10 }}>
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
                <span>I agree that Ghazette keeps this address, encrypted, to send me the notifications I choose, as described in the <Link href="/privacy">privacy notice</Link>. I can unsubscribe from any email.</span>
              </label>
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                <button className="btn primary sm" disabled={pending || !input.trim() || !consent}
                  onClick={() => run(() => setEmailAction(input, consent), "Check your inbox for a confirmation link (it works for 48 hours).", () => { setInput(""); setChanging(false); })}>
                  Send confirmation link
                </button>
                {changing && <button className="btn sm" disabled={pending} onClick={() => setChanging(false)}>Cancel</button>}
              </div>
            </>
          )}

          {address && !changing && !verified && (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button className="btn sm" disabled={pending} onClick={() => run(resendEmailConfirmation, "Sent again. Check your inbox and spam folder.")}>Resend confirmation</button>
              <button className="btn sm" disabled={pending} onClick={() => setChanging(true)}>Use another address</button>
              <button className="btn sm" disabled={pending} onClick={() => run(removeEmailAction, "Address removed.")}>Remove</button>
            </div>
          )}

          {address && verified && !changing && (
            <>
              <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0" }}>
                <legend style={{ fontWeight: 600, marginBottom: 6 }}>How often</legend>
                {[
                  ["instant", "As it happens"],
                  ["daily", "Daily digest (morning)"],
                  ["weekly", "Weekly digest"],
                ].map(([v, label]) => (
                  <label key={v} style={{ display: "inline-flex", gap: 6, marginRight: 16, alignItems: "center" }}>
                    <input type="radio" name="email-frequency" value={v} checked={freq === v} onChange={() => setFreq(v)} /> {label}
                  </label>
                ))}
              </fieldset>
              <fieldset style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
                <legend style={{ fontWeight: 600, marginBottom: 6 }}>Email me when</legend>
                {allCategories.map((c) => (
                  <label key={c.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 4 }}>
                    <input type="checkbox" checked={cats.includes(c.key)} style={{ marginTop: 3 }}
                      onChange={(e) => setCats(e.target.checked ? [...cats, c.key] : cats.filter((k) => k !== c.key))} />
                    <span>{c.label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button className="btn primary sm" disabled={pending || !dirty} onClick={() => run(() => saveEmailPreferences(freq, cats), "Saved.")}>Save email settings</button>
                <button className="btn sm" disabled={pending} onClick={() => setChanging(true)}>Change address</button>
                <button className="btn sm" disabled={pending} onClick={() => run(removeEmailAction, "Address removed. You will get no more emails.")}>Stop emails and remove address</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

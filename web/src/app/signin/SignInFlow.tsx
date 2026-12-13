"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { chooseDisplay, completeSignIn, setProfilePublic, startSignIn } from "@/app/actions";
import { Icon } from "@/components/Icon";

function formatCard(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 10);
  return d.length ? `GHA-${d.slice(0, 9)}${d.length > 9 ? "-" + d.slice(9) : ""}` : "";
}

export function SignInFlow({ next, demo, signedIn }: { next: string; demo: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [card, setCard] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<{ challengeId: string; devCode?: string } | null>(null);
  const [display, setDisplay] = useState("region");
  const [consent, setConsent] = useState(false);
  const [showProfile, setShowProfile] = useState(true);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const send = () => start(async () => {
    setError("");
    const r = await startSignIn(card, phone, consent);
    if (!r.ok) return setError(r.error);
    setChallenge(r.data); setStep(2);
  });
  const verify = () => start(async () => {
    setError("");
    const r = await completeSignIn(challenge!.challengeId, code);
    if (!r.ok) return setError(r.error);
    if (r.data.isNew) setStep(3); else { router.push(next); router.refresh(); }
  });
  const finish = () => start(async () => {
    const r = await chooseDisplay(display);
    if (!r.ok) return setError(r.error);
    if (!showProfile) {
      const v = await setProfilePublic(false);
      if (!v.ok) return setError(v.error);
    }
    router.push(next); router.refresh();
  });

  if (signedIn && step === 1)
    return (
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <div className="verified-badge"><Icon name="check" size={32} /></div>
        <h1>You’re signed in</h1>
        <p className="muted">Your Ghana Card is already verified.</p>
        <Link className="btn primary" href={next} style={{ marginTop: 8 }}>Continue</Link>
      </div>
    );

  return (
    <div className="card auth-card">
      <div className="steps-mini">{[1, 2, 3].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      {step === 1 && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <h1>Verify with your Ghana Card</h1>
          <p className="muted" style={{ margin: "4px 0 12px" }}>One verified person, one voice. We check your card with the National Identification Authority and keep only a coded fingerprint of the number — never the number itself or your card image.</p>
          <div className="ghana-card"><div style={{ fontWeight: 700, letterSpacing: ".08em" }}>ECOWAS IDENTITY CARD</div><div className="gc-num">{card || "GHA-•••••••••-•"}</div><div style={{ opacity: 0.85 }}>Personal ID number</div></div>
          <div className="field"><label htmlFor="card">Ghana Card number</label>
            <input id="card" type="text" inputMode="numeric" autoComplete="off" value={card} onChange={(e) => setCard(formatCard(e.target.value))} placeholder="GHA-123456789-0" style={{ fontFamily: "ui-monospace,Menlo,monospace", letterSpacing: ".04em" }} /></div>
          <div className="field"><label htmlFor="phone">Mobile number (for the one-time code)</label>
            <input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 000 0000" /></div>
          <label className="consent" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginTop: 12 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I have read the <Link href="/privacy" target="_blank">privacy notice</Link> and agree that Gazette processes my data as it describes, under the Data Protection Act, 2012 (Act 843). I can download or delete my data at any time.</span>
          </label>
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn primary" style={{ width: "100%", marginTop: 16, height: 42 }} disabled={pending}>{pending && <span className="spinner" />} Continue</button>
          {demo && <p className="faint" style={{ fontSize: 12, marginTop: 12 }}><Icon name="info" size={12} /> Demo mode: any well-formed number works (except GHA-999999999-9). Or <Link href={`/demo?next=${encodeURIComponent(next)}`}>use a demo account</Link>.</p>}
        </form>
      )}
      {step === 2 && (
        <form onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <h1>Enter the code we sent</h1>
          <p className="muted" style={{ margin: "4px 0 12px" }}>We sent a 6-digit code by SMS to the number you gave. It expires in 10 minutes.</p>
          <div className="field"><label htmlFor="code">One-time code</label>
            <input id="code" className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus /></div>
          {challenge?.devCode && <div className="dev-code">Demo mode — no SMS is sent. Your code is <b>{challenge.devCode}</b>.</div>}
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn primary" style={{ width: "100%", marginTop: 16, height: 42 }} disabled={pending || code.length !== 6}>{pending && <span className="spinner" />} Verify</button>
          <button type="button" className="btn ghost" style={{ width: "100%", marginTop: 6 }} onClick={() => { setStep(1); setCode(""); setError(""); }}>Start again</button>
        </form>
      )}
      {step === 3 && (
        <div>
          <div className="verified-badge"><Icon name="check" size={32} /></div>
          <h1 style={{ textAlign: "center" }}>You’re verified</h1>
          <p className="muted" style={{ textAlign: "center", margin: "4px 0 12px" }}>Choose how you appear next to your proposals.</p>
          <div className="field"><select value={display} onChange={(e) => setDisplay(e.target.value)} aria-label="Public display">
            <option value="region">Verified citizen · your region (recommended)</option>
            <option value="initials">First name and initial · region</option>
            <option value="full">Full name · region</option>
          </select></div>
          <p className="faint" style={{ fontSize: 12 }}>Parliament still knows each voice belongs to a unique, real citizen. You can change this later.</p>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginTop: 8 }}>
            <input type="checkbox" checked={showProfile} onChange={(e) => setShowProfile(e.target.checked)} style={{ marginTop: 3 }} />
            <span>Show a public page of my contribution activity (how many contributions I make each day, under the name above). You can turn it off any time in your account.</span>
          </label>
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn primary" style={{ width: "100%", marginTop: 12, height: 42 }} disabled={pending} onClick={finish}>Start contributing</button>
        </div>
      )}
    </div>
  );
}

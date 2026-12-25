"use client";
import { useState, useTransition, type ReactNode } from "react";
import { finishTwoFactorSetup, startTwoFactorSetup } from "@/app/actions";

/** Show recovery codes once, with copy and download. */
export function RecoveryCodes({ codes, onDone, doneLabel = "I have saved these codes" }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Ghazette recovery codes\nEach code works once. Keep them somewhere safe, away from your phone.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "ghazette-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div>
      <p style={{ margin: "4px 0 8px" }}><b>Save your recovery codes.</b> If you lose your phone, each code lets you sign in once. This is the only time we show them.</p>
      <ol className="recovery-codes" style={{ columns: 2, fontFamily: "ui-monospace,Menlo,monospace", fontSize: 15, background: "var(--bg-2, #f4f4f1)", borderRadius: 8, padding: "10px 10px 10px 34px", margin: 0 }}>
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ol>
      <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(codes.join("\n")).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="btn sm" onClick={download}>Download</button>
        <button type="button" className="btn sm" onClick={() => window.print()}>Print</button>
      </div>
      <button type="button" className="btn primary" style={{ width: "100%", marginTop: 14, height: 42 }} onClick={onDone}>{doneLabel}</button>
    </div>
  );
}

/**
 * Add Ghazette to an authenticator app: QR code (or key to type), confirm with the first code, then
 * show the recovery codes. Used on the sign-in page (required setup) and on the account page.
 */
export function TwoFactorSetup({ onDone, intro, footer, replace }: { onDone: () => void; intro?: ReactNode; footer?: ReactNode; replace?: { needsProof: boolean } }) {
  const [setup, setSetup] = useState<{ key: string; uri: string; qr: string } | null>(null);
  const [proof, setProof] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const begin = () => start(async () => {
    setError("");
    const r = await startTwoFactorSetup(replace?.needsProof ? proof : undefined);
    if (!r.ok) return setError(r.error);
    setSetup(r.data);
  });
  const confirm = () => start(async () => {
    setError("");
    const r = await finishTwoFactorSetup(code);
    if (!r.ok) return setError(r.error);
    setCodes(r.data.recoveryCodes);
  });

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;

  if (!setup && replace)
    return (
      <form onSubmit={(e) => { e.preventDefault(); begin(); }}>
        <p style={{ margin: "4px 0 12px" }}>Add Ghazette to the authenticator app on your new phone. Your old phone keeps working until the new one is confirmed, and you get a fresh set of recovery codes.</p>
        {replace.needsProof && (
          <div className="field"><label htmlFor="tf-proof">A code from your current app, or one of your recovery codes</label>
            <input id="tf-proof" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={proof} onChange={(e) => setProof(e.target.value)} style={{ fontFamily: "ui-monospace,Menlo,monospace" }} autoFocus /></div>
        )}
        {error && <div className="err" role="alert">{error}</div>}
        <button className="btn primary" style={{ width: "100%", height: 42, marginTop: 8 }} disabled={pending || (replace.needsProof && proof.trim().length < 6)}>{pending && <span className="spinner" />} Continue</button>
        {footer}
      </form>
    );

  if (!setup)
    return (
      <div>
        {intro}
        <p className="muted" style={{ margin: "4px 0 12px" }}>You need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator, Authy or 1Password. It makes a new 6-digit code every 30 seconds, and works without data or signal.</p>
        {error && <div className="err" role="alert">{error}</div>}
        <button type="button" className="btn primary" style={{ width: "100%", height: 42 }} disabled={pending} onClick={begin}>{pending && <span className="spinner" />} Set up an authenticator app</button>
        {footer}
      </div>
    );

  return (
    <form onSubmit={(e) => { e.preventDefault(); confirm(); }}>
      <ol style={{ paddingLeft: 18, margin: "4px 0 12px", lineHeight: 1.6 }}>
        <li>In your authenticator app, add an account and scan this code.</li>
        <li>Enter the 6-digit code the app shows for Ghazette.</li>
      </ol>
      <div style={{ textAlign: "center" }}>
        <img src={setup.qr} width={220} height={220} alt="QR code to add Ghazette to an authenticator app" style={{ imageRendering: "pixelated", border: "1px solid var(--line, #ddd)", borderRadius: 8 }} />
      </div>
      <details style={{ margin: "8px 0", fontSize: 13 }}>
        <summary>Can’t scan? Type this key instead</summary>
        <div style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: 15, letterSpacing: ".04em", marginTop: 6, userSelect: "all" }}>{setup.key}</div>
        <div className="faint">Time-based, 6 digits. On this phone you can also <a href={setup.uri}>open it in your app</a>.</div>
      </details>
      <div className="field"><label htmlFor="totp-setup">Code from the app</label>
        <input id="totp-setup" className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus /></div>
      {error && <div className="err" role="alert">{error}</div>}
      <button className="btn primary" style={{ width: "100%", marginTop: 12, height: 42 }} disabled={pending || code.length !== 6}>{pending && <span className="spinner" />} {replace ? "Confirm the new phone" : "Turn on two-factor sign-in"}</button>
      {footer}
    </form>
  );
}

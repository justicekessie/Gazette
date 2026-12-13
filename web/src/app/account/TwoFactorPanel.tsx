"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { newRecoveryCodes, turnOffTwoFactor } from "@/app/actions";
import { RecoveryCodes, TwoFactorSetup } from "@/components/TwoFactorSetup";

type Props = { enabled: boolean; enabledAt: string | null; required: boolean; recoveryCodesLeft: number; recentRecovery: boolean };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function TwoFactorPanel({ enabled, enabledAt, required, recoveryCodesLeft, recentRecovery }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "setup" | "codes" | "off" | "replace">(recentRecovery ? "replace" : "idle");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const reset = () => { setMode("idle"); setCode(""); setCodes(null); setError(""); router.refresh(); };

  const confirmWithCode = () => start(async () => {
    setError("");
    if (mode === "codes") {
      const r = await newRecoveryCodes(code);
      if (!r.ok) return setError(r.error);
      setCodes(r.data.recoveryCodes);
    } else {
      const r = await turnOffTwoFactor(code);
      if (!r.ok) return setError(r.error);
      reset();
    }
  });

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }} id="two-factor">
      <h2 style={{ marginTop: 0 }}>Two-factor sign-in</h2>
      {!enabled && mode !== "setup" && (
        <>
          <p style={{ marginTop: 0 }}>
            {required
              ? "Your account holds an office or a seat, so two-factor sign-in is required."
              : "Optional. After the SMS code, you would also enter a code from an authenticator app on your phone, so someone who gets hold of your SIM still cannot sign in as you."}
          </p>
          <button className="btn primary sm" onClick={() => setMode("setup")}>Turn on</button>
        </>
      )}
      {!enabled && mode === "setup" && <TwoFactorSetup onDone={reset} />}

      {enabled && (
        <>
          <p style={{ marginTop: 0 }}>
            On{enabledAt ? ` since ${fmt(enabledAt)}` : ""}, with an authenticator app. {recoveryCodesLeft} of 10 recovery codes left.
            {required && " Required for your account."}
          </p>
          {recoveryCodesLeft <= 3 && mode === "idle" && !recentRecovery && <div className="err" role="status" style={{ marginBottom: 8 }}>You are running out of recovery codes. Make a new set.</div>}
          {mode === "replace" ? (
            <TwoFactorSetup onDone={reset} replace={{ needsProof: !recentRecovery }}
              footer={<button type="button" className="btn ghost" style={{ width: "100%", marginTop: 6 }} onClick={() => { setMode("idle"); setError(""); }}>Cancel</button>} />
          ) : codes ? (
            <RecoveryCodes codes={codes} onDone={reset} doneLabel="Done" />
          ) : mode === "idle" ? (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button className="btn sm" onClick={() => setMode("replace")}>Move to a new phone</button>
              <button className="btn sm" onClick={() => setMode("codes")}>New recovery codes</button>
              {!required && <button className="btn sm danger" onClick={() => setMode("off")}>Turn off</button>}
            </div>
          ) : (
            <form className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); confirmWithCode(); }}>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="tf-code">{mode === "codes" ? "Code from your app (your old recovery codes stop working)" : "Code from your app to turn it off"}</label>
                <input id="tf-code" className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
              </div>
              <button className={`btn sm ${mode === "off" ? "danger" : "primary"}`} disabled={pending || code.length !== 6}>{mode === "codes" ? "Make new codes" : "Turn off"}</button>
              <button type="button" className="btn sm" onClick={() => { setMode("idle"); setCode(""); setError(""); }}>Cancel</button>
            </form>
          )}
        </>
      )}
      {error && <div className="err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    </section>
  );
}

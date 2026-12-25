"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { passwordAccess, signOut, submitSecondFactor } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { TwoFactorSetup } from "@/components/TwoFactorSetup";

import { CONSTITUENCIES } from "@/lib/constituencies";
import { REGIONS, type Region } from "@/lib/domain";

type Step = 1 | "verify" | "setup";

export function SignInFlow(props: React.ComponentProps<typeof AccessForm>) {
  return (
    <div className="access-page">
      <div className={props.signup ? "access-panel join" : "access-panel"}>
        <div className="access-brand">
          <div className="ab-top">
            <Image src="/gazette.png" width={44} height={44} priority unoptimized alt="" />
            <strong>Ghazette</strong>
          </div>
          <p className="ab-line">Read the bills.<br />Shape the law.</p>
          <ul className="ab-points">
            <li><b>One person, one voice.</b> Votes count only from people verified with a Ghana Card.</li>
            <li><b>Nobody edits what you write.</b> Every proposal gets a public answer.</li>
            <li><b>Your data stays yours.</b> Coded fingerprints, never your card number, under Act 843.</li>
          </ul>
          <span className="ab-foot">Every bill before Parliament, clause by clause, open to every citizen.</span>
        </div>
        <AccessForm {...props} />
      </div>
    </div>
  );
}

function AccessForm({
  signup = false,
  next,
  demo,
  signedIn,
  pendingStep = null,
}: {
  signup?: boolean;
  next: string;
  demo: boolean;
  signedIn: boolean;
  pendingStep?: "verify" | "setup" | null;
}) {
  const router = useRouter();
  const admin = !signup && next === "/admin";
  const [replace, setReplace] = useState(false);
  const [step, setStep] = useState<Step>(pendingStep ?? 1);
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [codesLeft, setCodesLeft] = useState<number | null>(null);
  const [region, setRegion] = useState<Region | "">("");
  const [method, setMethod] = useState<"email" | "nia">("email");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const restart = () => {
    setStep(1);
    setMfaCode("");
  };
  function submit(form: FormData) {
    setError("");
    start(async () => {
      const response = await passwordAccess(form);
      if (!response.ok) return setError(response.error);
      if (response.data.next === "replace") return setReplace(true);
      if (response.data.next) setStep(response.data.next);
      else done();
    });
  }
  const verifySecond = () =>
    start(async () => {
      setError("");
      const r = await submitSecondFactor(mfaCode);
      if (!r.ok) {
        if (/Sign in again|expired/.test(r.error)) restart();
        return setError(r.error);
      }
      if (r.data.recoveryCodesLeft !== null) return setCodesLeft(r.data.recoveryCodesLeft);
      router.push(next);
      router.refresh();
    });
  const done = () => {
    router.push(next);
    router.refresh();
  };
  if (signedIn && step === 1)
    return (
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <div className="verified-badge">
          <Icon name="check" size={32} />
        </div>
        <h1>You’re signed in</h1>
        <p className="muted">Continue to Ghazette.</p>
        <Link className="btn primary" href={next} style={{ marginTop: 8 }}>
          Continue
        </Link>
      </div>
    );

  return (
    <div className={"card auth-card access" + (signup ? " registration" : "")}>
      {step === "verify" &&
        (codesLeft !== null ? (
          <div>
            <h1>Signed in with a recovery code</h1>
            <p className="muted" style={{ margin: "4px 0 12px" }}>
              That code is now used up. You have <b>{codesLeft}</b> recovery code{codesLeft === 1 ? "" : "s"} left.
              {codesLeft <= 3 ? " Make a new set in your account soon." : ""} If you lost your phone, move two-factor
              sign-in to your new phone from your account page now.
            </p>
            <div className="row" style={{ gap: 8 }}>
              <Link className="btn primary" href="/account#two-factor">
                Set up my new phone
              </Link>
              <button type="button" className="btn" onClick={done}>
                Continue
              </button>
            </div>
          </div>
        ) : (
          <form
            method="post"
            onSubmit={(e) => {
              e.preventDefault();
              verifySecond();
            }}
          >
            <h1>Two-factor sign-in</h1>
            <p className="muted" style={{ margin: "4px 0 12px" }}>
              {useRecovery
                ? "Enter one of the recovery codes you saved when you set up two-factor sign-in. Each code works once."
                : "Open your authenticator app and enter the 6-digit code for Ghazette."}
            </p>
            <div className="field">
              <label htmlFor="mfa">{useRecovery ? "Recovery code" : "Authenticator code"}</label>
              {useRecovery ? (
                <input
                  id="mfa"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="abcd-efgh-jk"
                  style={{ fontFamily: "ui-monospace,Menlo,monospace" }}
                  autoFocus
                />
              ) : (
                <input
                  id="mfa"
                  className="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                  autoFocus
                />
              )}
            </div>
            {error && (
              <div className="err" role="alert">
                {error}
              </div>
            )}
            <button
              className="btn primary"
              style={{ width: "100%", marginTop: 16, height: 42 }}
              disabled={
                pending || (useRecovery ? mfaCode.replace(/[^a-z0-9]/gi, "").length !== 10 : mfaCode.length !== 6)
              }
            >
              {pending && <span className="spinner" />} Verify
            </button>
            <button
              type="button"
              className="btn ghost"
              style={{ width: "100%", marginTop: 6 }}
              onClick={() => {
                setUseRecovery(!useRecovery);
                setMfaCode("");
                setError("");
              }}
            >
              {useRecovery ? "Use my authenticator app" : "Lost your phone? Use a recovery code"}
            </button>
            {useRecovery && (
              <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
                No recovery codes either? Contact the Clerk’s office. After checking who you are, they can reset
                two-factor sign-in on your account.
              </p>
            )}
          </form>
        ))}
      {step === "setup" && (
        <div>
          <h1>Protect your official account</h1>
          <TwoFactorSetup
            onDone={done}
            intro={
              <p style={{ margin: "4px 0 8px" }}>
                Your account holds an office or a seat in Parliament, so it needs a second step at sign-in. Set it up
                once now; afterwards you will enter a code from your phone each time you sign in.
              </p>
            }
            footer={
              <button
                type="button"
                className="btn ghost"
                style={{ width: "100%", marginTop: 6 }}
                onClick={() => start(() => signOut())}
              >
                Not now (sign out)
              </button>
            }
          />
        </div>
      )}
      {step === 1 && (
        <>
          <h1>{admin ? "Administrator sign in" : signup ? "Create your account" : "Sign in to Ghazette"}</h1>
          <p className="muted">
            {admin
              ? "Use your administrator email and password. An authenticator is required for dashboard access."
              : signup
                ? "Join the discussion on bills before Parliament."
                : "Use your email or your NIA number and phone."}
          </p>
          {!signup && !admin && (
            <div className="access-switch">
              {(["email", "nia"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={pending}
                  aria-pressed={method === k}
                  onClick={() => {
                    setReplace(false);
                    setMethod(k);
                    setError("");
                  }}
                >
                  {k === "email" ? "Email" : "NIA + phone"}
                </button>
              ))}
            </div>
          )}
          <form
            method="post"
            key={method}
            onSubmit={(e) => {
              e.preventDefault();
              submit(new FormData(e.currentTarget));
            }}
          >
            <input type="hidden" name="method" value={signup ? "signup" : method} />
            <div className="access-fields">
              {signup && (
                <>
                  <label>
                    First name
                    <input name="firstName" autoComplete="given-name" required maxLength={100} />
                  </label>
                  <label>
                    Last name
                    <input name="lastName" autoComplete="family-name" required maxLength={100} />
                  </label>
                  <label>
                    Date of birth
                    <input
                      type="date"
                      name="dob"
                      autoComplete="bday"
                      required
                      max={new Date().toISOString().slice(0, 10)}
                    />
                  </label>
                  <label>
                    Region
                    <select
                      name="region"
                      required
                      value={region}
                      onChange={(e) => setRegion(e.target.value as Region | "")}
                      autoComplete="address-level1"
                    >
                      <option value="" disabled>
                        Select region
                      </option>
                      {[...REGIONS].sort().map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Constituency
                    <select key={region} name="constituency" required disabled={!region} defaultValue="">
                      <option value="" disabled>
                        {region ? "Select constituency" : "Select a region first"}
                      </option>
                      {region && CONSTITUENCIES[region].map((seat) => <option key={seat}>{seat}</option>)}
                    </select>
                  </label>
                </>
              )}
              {(signup || method === "nia") && (
                <label>
                  NIA number {signup && <span className="muted">(optional)</span>}
                  <input
                    name="nia"
                    required={!signup}
                    maxLength={15}
                    autoComplete="off"
                    placeholder="GHA-123456789-0"
                  />
                </label>
              )}
              {(signup || method === "email") && (
                <label>
                  Email address
                  <input
                    name="email"
                    type="email"
                    autoComplete={signup ? "email" : "username"}
                    required
                    maxLength={254}
                  />
                </label>
              )}
              {(signup || method === "nia") && (
                <label>
                  Phone number
                  <input
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    placeholder="024 000 0000"
                    maxLength={24}
                  />
                </label>
              )}
              <label className="wide">
                {replace ? "Temporary password" : "Password"}
                <span className="password-line">
                  <input
                    name="password"
                    required
                    type={visible ? "text" : "password"}
                    autoComplete={signup ? "new-password" : "current-password"}
                    minLength={12}
                    maxLength={128}
                  />
                  <button type="button" onClick={() => setVisible(!visible)}>
                    {visible ? "Hide" : "Show"}
                  </button>
                </span>
              </label>
              {replace && (
                <label className="wide">
                  Set a new password
                  <input
                    type="password"
                    name="newPassword"
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    autoFocus
                  />
                  <small>
                    Choose a different password with at least 12 characters. Use it for all future sign-ins.
                  </small>
                </label>
              )}
            </div>
            {signup && (
              <>
                <p className="muted">
                  Use at least 12 characters. Your NIA number enables another sign-in option. It does not verify your
                  identity. To vote or support proposals, verify with your Ghana Card in your account after signing up.
                </p>
                <label>
                  <input type="checkbox" name="consent" required /> I agree to the{" "}
                  <Link href="/privacy" target="_blank">
                    privacy notice
                  </Link>
                  .
                </label>
              </>
            )}
            {error && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary access-submit" disabled={pending}>
              {pending ? "Please wait…" : replace ? "Save password and continue" : signup ? "Sign up" : "Sign in"}
            </button>
          </form>
          {!admin && (
            <p>
              {signup ? "Already registered?" : "New to Ghazette?"}{" "}
              <Link href={(signup ? "/signin" : "/signup") + "?next=" + encodeURIComponent(next)}>
                {signup ? "Sign in" : "Sign up"}
              </Link>
            </p>
          )}
          {admin && <Link href="/signin">Return to regular sign in</Link>}
          {demo && !admin && !signup && (
            <Link href={"/demo?next=" + encodeURIComponent(next)}>Explore demo accounts</Link>
          )}
        </>
      )}
    </div>
  );
}

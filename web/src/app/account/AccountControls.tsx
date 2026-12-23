"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptPrivacyNotice, changeRegion, chooseDisplay, deleteMyAccount, setProfilePublic } from "@/app/actions";
import { REGIONS, REGION_CHANGE_DAYS } from "@/lib/domain";

type Props = {
  profilePublic: boolean;
  profileHref: string;
  consent: { current: boolean; version: string | null; at: string | null; latest: string };
  closedByAdmin: boolean;
  region: { current: string; nextChange: string | null };
};

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function AccountControls({ profilePublic, profileHref, consent, closedByAdmin, region }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [display, setDisplay] = useState("");
  const [newRegion, setNewRegion] = useState("");
  const [confirm, setConfirm] = useState("");
  const [askDelete, setAskDelete] = useState(false);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => start(async () => {
    setError("");
    const r = await fn();
    if (!r.ok) return setError(r.error ?? "Something went wrong.");
    after ? after() : router.refresh();
  });

  return (
    <>
      {error && <div className="err" role="alert" style={{ marginTop: 12 }}>{error}</div>}

      <section className="card" style={{ padding: 16, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Consent</h2>
        {consent.current
          ? <p style={{ margin: 0 }}>You agreed to the <Link href="/privacy">privacy notice</Link> (version {consent.latest}){consent.at ? ` on ${fmt(consent.at)}` : ""}. To withdraw consent, delete your account below.</p>
          : <>
              <p style={{ marginTop: 0 }}>{consent.version ? `You agreed to an earlier version (${consent.version}) of the privacy notice.` : "We have no record of you agreeing to the privacy notice."} Please read the <Link href="/privacy">current notice</Link> (version {consent.latest}).</p>
              <button className="btn primary sm" disabled={pending} onClick={() => run(acceptPrivacyNotice)}>I have read it and agree</button>
            </>}
      </section>

      <section className="card" style={{ padding: 16, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>How you appear</h2>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <select value={display} onChange={(e) => setDisplay(e.target.value)} aria-label="Public display">
            <option value="">Change how your name is shown…</option>
            <option value="region">Participant · your region</option>
            <option value="initials">First name and initial · region</option>
            <option value="full">Full name · region</option>
          </select>
          <button className="btn sm" disabled={pending || !display} onClick={() => run(() => chooseDisplay(display), () => { setDisplay(""); router.refresh(); })}>Save</button>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 14 }}>
          <input type="checkbox" checked={profilePublic} disabled={pending} onChange={(e) => run(() => setProfilePublic(e.target.checked))} style={{ marginTop: 3 }} />
          <span>Show my <Link href={profileHref}>contribution activity page</Link> publicly. When this is off, the page is hidden from everyone but you, and your name on proposals no longer links to it.</span>
        </label>
      </section>

      <section className="card" style={{ padding: 16, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Your region</h2>
        <p style={{ marginTop: 0 }}>You take part from <b>{region.current || "no region"}</b>. It starts as the region on your identity record; change it if you live somewhere else now. Your region is used only to count clause votes by region, and region results are shown only when at least 10 people voted there. You can change it once every {REGION_CHANGE_DAYS} days.</p>
        {region.nextChange
          ? <p className="faint" style={{ margin: 0 }}>You can change your region again from {fmt(region.nextChange)}.</p>
          : <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <select value={newRegion} onChange={(e) => setNewRegion(e.target.value)} aria-label="Region">
                <option value="">Choose a region…</option>
                {REGIONS.filter((r) => r !== region.current).map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <button className="btn sm" disabled={pending || !newRegion} onClick={() => run(() => changeRegion(newRegion), () => { setNewRegion(""); router.refresh(); })}>Save</button>
            </div>}
      </section>

      <section className="card" style={{ padding: 16, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Download your data</h2>
        <p style={{ marginTop: 0 }}>A JSON file with everything we hold about you: your profile, contributions, endorsements, follows, notifications and the audit trail of your own actions.</p>
        <a className="btn sm" href="/account/export" download>Download my data</a>
      </section>

      <section className="card" style={{ padding: 16, marginTop: 16, borderColor: "var(--red, #b42318)" }}>
        <h2 style={{ marginTop: 0 }}>Delete your account</h2>
        {closedByAdmin
          ? <p style={{ margin: 0 }}>Your account holds a public office or a verified MP seat, so it is closed by an administrator or the Clerk’s office. That keeps official acts attributable. Please contact them to close it.</p>
          : <>
              <p style={{ marginTop: 0 }}>We remove your personal data: your sign-in credentials, registration details, name, region, coded Ghana Card and phone fingerprints, sessions, notifications, follows, endorsements and clause votes. Proposals that were never published are deleted. Proposals already published on a bill stay on the legislative record but are shown as by “Former participant”, and can no longer be linked to you. You can sign up again later to start a new account.</p>
              {!askDelete
                ? <button className="btn sm" onClick={() => setAskDelete(true)}>Delete my account…</button>
                : <form onSubmit={(e) => { e.preventDefault(); run(() => deleteMyAccount(confirm), () => { router.push("/"); router.refresh(); }); }}>
                    <div className="field"><label htmlFor="confirm-delete">Type DELETE to confirm. This cannot be undone.</label>
                      <input id="confirm-delete" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></div>
                    <div className="row" style={{ gap: 8 }}>
                      <button className="btn primary sm" disabled={pending || confirm.trim().toUpperCase() !== "DELETE"} style={{ background: "var(--red, #b42318)", borderColor: "var(--red, #b42318)" }}>Delete my account</button>
                      <button type="button" className="btn ghost sm" onClick={() => { setAskDelete(false); setConfirm(""); }}>Cancel</button>
                    </div>
                  </form>}
            </>}
      </section>
    </>
  );
}

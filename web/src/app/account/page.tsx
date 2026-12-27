import { WhatsApp } from "./WhatsApp";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentSession, demoMode } from "@/lib/auth";
import { identityAvailable } from "@/lib/identity/provider";
import { isOfficial } from "@/lib/permissions";
import { db } from "@/lib/db";
import { publicName, REGION_CHANGE_DAYS } from "@/lib/domain";
import { OFFICIAL_ROLES, PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { RECOVERY_REPLACE_WINDOW_MS, twoFactorStatus } from "@/lib/services/two-factor";
import { AccountControls } from "./AccountControls";
import { IdentityPanel } from "./IdentityPanel";
import { TwoFactorPanel } from "./TwoFactorPanel";
import { EmailSettings } from "./EmailSettings";
import { PushSettings } from "./PushSettings";
import { EMAIL_CATEGORIES, emailSettingsView } from "@/lib/services/email";
import { pushConfigured, pushPublicKey } from "@/lib/services/push";

export const metadata: Metadata = { title: "Account and privacy" };
export const dynamic = "force-dynamic";

export default async function Account({searchParams}:{searchParams: Promise<{wa?:string;next?:string}>}) {
  const session = await currentSession();
  const me = session && !session.needs ? session.user : null;
  if (!me) redirect("/signin?next=/account");
  // Signed in with a recovery code just now (lost phone): offer to set up the new phone straight away.
  const recentRecovery = session!.mfaMethod === "recovery" && !!session!.mfaAt && session!.mfaAt.getTime() > Date.now() - RECOVERY_REPLACE_WINDOW_MS;
  const [proposals, replies, votes, supports, follows, notifications, office, smsAlerts, twoFactor] = await Promise.all([
    db.proposal.count({ where: { authorId: me.id, parentId: null } }),
    db.proposal.count({ where: { authorId: me.id, parentId: { not: null } } }),
    db.clauseVote.count({ where: { userId: me.id } }),
    db.support.count({ where: { userId: me.id } }),
    db.follow.count({ where: { userId: me.id } }),
    db.notification.count({ where: { userId: me.id } }),
    db.affiliation.findFirst({ where: { userId: me.id, kind: { in: ["mp", "office"] }, verifiedAt: { not: null }, revokedAt: null } }),
    me.phoneHash ? db.smsSubscription.count({ where: { contact: { phoneHash: me.phoneHash } } }) : 0,
    twoFactorStatus(me.id),
  ]);
  const { next } = await searchParams;
  const backTo = next && /^\/bills\/[\w-]+(\?clause=[\w.-]+)?$/.test(next) ? next : null;
  const email = await emailSettingsView(me.id);
  const closedByAdmin = OFFICIAL_ROLES.includes(me.role) || !!office;
  const consentCurrent = me.consentVersion === PRIVACY_NOTICE_VERSION;
  const nextRegionChange = me.regionUpdatedAt ? new Date(me.regionUpdatedAt.getTime() + REGION_CHANGE_DAYS * 86_400_000) : null;
  const waError = (await searchParams).wa === "error";
  const firstName = (me.fullName ?? "").split(/\s+/)[0];
  const NAV = [
    ["Profile", [["hold", "What we hold"], ["appear", "How you appear"], ["region", "Your region"]]],
    ["Sign-in and identity", [...(!isOfficial(me) ? [["identity", "Identity"]] : []), ["two-factor", "Two-factor sign-in"]]],
    ["Notifications", [["email", "Email"], ["whatsapp", "WhatsApp"]]],
    ["Your data", [["consent", "Consent"], ["download", "Download"], ["delete", "Delete your account"]]],
  ] as const;
  const controls = {
    profilePublic: me.profilePublic, profileHref: `/people/${me.id}`,
    consent: { current: consentCurrent, version: me.consentVersion, at: me.consentedAt?.toISOString() ?? null, latest: PRIVACY_NOTICE_VERSION },
    closedByAdmin,
    region: { current: me.region, nextChange: nextRegionChange && nextRegionChange > new Date() ? nextRegionChange.toISOString() : null },
  };
  return (
    <div className="howto acct">
      <header className="ideas-head">
        <div>
          <div className="kicker">Account and privacy</div>
          <h1>{firstName ? `${firstName}, your account` : "Your account"}</h1>
          <p className="dek">Your rights under the Data Protection Act, 2012 (Act 843), in one place. Read the <Link href="/privacy">privacy notice</Link> for the details.</p>
          <div className="acct-status">
            {!isOfficial(me) && <a href="#identity" className={`st ${me.verifiedAt ? "amended" : "debated"}`}>{me.verifiedAt ? "Identity verified" : "Identity not verified"}</a>}
            <a href="#two-factor" className={`st ${twoFactor.enabled ? "amended" : twoFactor.required ? "conflict" : "settled"}`}>{twoFactor.enabled ? "Two-factor on" : twoFactor.required ? "Two-factor required" : "Two-factor off"}</a>
            <a href="#consent" className={`st ${consentCurrent ? "amended" : "debated"}`}>{consentCurrent ? "Privacy notice agreed" : "New privacy notice to read"}</a>
            <span className="st settled">Shown as {publicName(me)}</span>
          </div>
        </div>
        <dl className="figures">
          <div><dt>proposals</dt><dd>{proposals}</dd></div>
          <div><dt>clause votes</dt><dd>{votes}</dd></div>
          <div><dt>endorsements</dt><dd>{supports}</dd></div>
        </dl>
      </header>

      <div className="pv-grid">
        <nav className="pv-toc acct-nav" aria-label="Account sections">
          {NAV.map(([group, items]) => (
            <div key={group}>
              <h2 className="eyebrow">{group}</h2>
              <ol>{items.map(([id, t]) => <li key={id}><a href={`#${id}`}>{t}</a></li>)}</ol>
            </div>
          ))}
        </nav>
        <div className="acct-body">
          <h2 className="acct-group">Profile</h2>
          <section className="card" id="hold">
            <h2>What we hold</h2>
            <div className="kv">
              <div><span>Shown publicly as</span><b>{publicName(me)}</b></div>
              <div><span>Name</span><b>{me.fullName ?? "none"}</b></div>
              <div><span>Region</span><b>{me.region}</b></div>
              <div><span>Identity</span><b>{me.verifiedAt ? "Ghana Card and phone stored as fingerprints" : "Self-reported details · not verified"}</b></div>
              {email.address && <div><span>Email</span><b>{email.verified ? "Kept encrypted to send notifications" : "Kept encrypted · not yet confirmed"}</b></div>}
              {smsAlerts > 0 && <div><span>SMS alerts</span><b>{smsAlerts} bill{smsAlerts === 1 ? "" : "s"} · number kept encrypted</b></div>}
              <div><span>Contributions</span><b>{proposals} proposals · {replies} replies · {votes} clause votes · {supports} endorsements</b></div>
              <div><span>Following</span><b>{follows} bill{follows === 1 ? "" : "s"} · {notifications} notifications</b></div>
              <div><span>Joined</span><b>{me.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</b></div>
            </div>
            {(email.address || smsAlerts > 0) && <p className="panel-sub">Remove your email below, or unsubscribe from any email. Text STOP to end SMS alerts and delete your number.</p>}
          </section>
          <AccountControls {...controls} part="profile" />

          <h2 className="acct-group">Sign-in and identity</h2>
          {/* Officials stay neutral and cannot vote, so they have nothing to verify for. */}
          {!isOfficial(me) && <IdentityPanel verified={!!me.verifiedAt} available={identityAvailable()} demo={demoMode()} next={backTo} />}
          <TwoFactorPanel enabled={twoFactor.enabled} enabledAt={twoFactor.enabledAt?.toISOString() ?? null} required={twoFactor.required} recoveryCodesLeft={twoFactor.recoveryCodesLeft} recentRecovery={recentRecovery && twoFactor.enabled} />

          <h2 className="acct-group">Notifications</h2>
          <EmailSettings
            enabled={email.enabled}
            address={email.address}
            verified={email.verified}
            frequency={email.frequency}
            categories={email.categories}
            allCategories={EMAIL_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
          />
          <PushSettings enabled={pushConfigured()} publicKey={pushPublicKey()} allCategories={EMAIL_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))} />
          <WhatsApp userId={me.id} error={waError} />

          <h2 className="acct-group">Your data</h2>
          <AccountControls {...controls} part="data" />
        </div>
      </div>
    </div>
  );
}

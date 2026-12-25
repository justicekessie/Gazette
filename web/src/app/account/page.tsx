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
import { EMAIL_CATEGORIES, emailSettingsView } from "@/lib/services/email";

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
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>ACCOUNT AND PRIVACY</div>
      <h1 style={{ margin: "4px 0 8px" }}>Your data</h1>
      <WhatsApp userId={me.id} error={(await searchParams).wa==="error"}/>
      <p className="muted">Your rights under the Data Protection Act, 2012 (Act 843), in one place. Read the <Link href="/privacy">privacy notice</Link> for the details.</p>

      <section className="card" style={{ padding: 16, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>What we hold</h2>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>Shown publicly as <b>{publicName(me)}</b></li>
          <li>Name: {me.fullName ?? "none"} · Region: {me.region}</li>
          <li>{me.verifiedAt ? "Ghana Card and phone stored as fingerprints" : "Self-reported details · Identity not verified"}</li>
          {email.address && <li>Email notifications{email.verified ? "" : " (not yet confirmed)"}: your address is kept encrypted to send them. Remove it below or unsubscribe from any email.</li>}
          {smsAlerts > 0 && <li>SMS alerts on for {smsAlerts} bill{smsAlerts === 1 ? "" : "s"}: your number is kept encrypted to send them. Text STOP to end them and delete it.</li>}
          <li>{proposals} proposals, {replies} replies, {votes} clause votes, {supports} endorsements, {follows} followed bills, {notifications} notifications</li>
          <li>Joined {me.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</li>
        </ul>
      </section>

      {/* Officials stay neutral and cannot vote, so they have nothing to verify for. */}
      {!isOfficial(me) && <IdentityPanel verified={!!me.verifiedAt} available={identityAvailable()} demo={demoMode()} next={backTo} />}
      <TwoFactorPanel enabled={twoFactor.enabled} enabledAt={twoFactor.enabledAt?.toISOString() ?? null} required={twoFactor.required} recoveryCodesLeft={twoFactor.recoveryCodesLeft} recentRecovery={recentRecovery && twoFactor.enabled} />
      <EmailSettings
        enabled={email.enabled}
        address={email.address}
        verified={email.verified}
        frequency={email.frequency}
        categories={email.categories}
        allCategories={EMAIL_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
      />

      <AccountControls
        profilePublic={me.profilePublic}
        profileHref={`/people/${me.id}`}
        consent={{ current: consentCurrent, version: me.consentVersion, at: me.consentedAt?.toISOString() ?? null, latest: PRIVACY_NOTICE_VERSION }}
        closedByAdmin={closedByAdmin}
        region={{ current: me.region, nextChange: nextRegionChange && nextRegionChange > new Date() ? nextRegionChange.toISOString() : null }}
      />
    </div>
  );
}

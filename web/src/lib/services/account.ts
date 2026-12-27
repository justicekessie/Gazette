import { db } from "../db";
import { DomainError } from "../errors";
import { CHALLENGE_RETENTION_MS, OFFICIAL_ROLES, PRIVACY_NOTICE_VERSION } from "../privacy";
import { REGION_CHANGE_DAYS, REGIONS } from "../domain";
import { audit } from "./audit";
import { unseal } from "../crypto";
import { deletePhoneData } from "./phone";
import { clearTwoFactor } from "./two-factor";
import { deleteEmailData, emailDataForExport } from "./email";

/**
 * Data subject rights under Ghana's Data Protection Act, 2012 (Act 843): consent, access (export),
 * objection to publication (profile opt-out) and deletion.
 *
 * Deletion approach: the account is anonymised, not erased row by row. Personal data (the hashed
 * Ghana Card and phone, name, region, titles, sessions, notifications, email address, follows, endorsements, clause
 * votes and their reasons, sign-in records) is removed. Proposals already published on a bill and change requests stay on the
 * legislative record, because committee decisions and the bill's versions refer to them, but
 * they are shown as by "Former participant" and can no longer be linked to the person. Proposals that
 * were never published (held or returned by moderation) are deleted outright.
 */

export async function recordConsent(userId: string, version = PRIVACY_NOTICE_VERSION) {
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { consentVersion: version, consentedAt: new Date() } });
    await audit(userId, "account.consent", `user:${userId}`, { version }, tx);
  });
}

export async function setProfileVisibility(userId: string, visible: boolean) {
  await db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { profilePublic: true, deletedAt: true } });
    if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
    if (u.profilePublic === visible) return;
    await tx.user.update({ where: { id: userId }, data: { profilePublic: visible } });
    await audit(userId, "account.profile_visibility", `user:${userId}`, { visible }, tx);
  });
}

/**
 * Change the region the person takes part from (where they live now, which can differ from the identity
 * record). Limited to once every REGION_CHANGE_DAYS so regional results cannot be skewed by hopping.
 * The audit entry records that it changed, not the region.
 */
export async function setRegion(userId: string, region: string, now = new Date()) {
  if (!(REGIONS as readonly string[]).includes(region)) throw new DomainError("Choose one of Ghana’s 16 regions.");
  await db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { region: true, regionUpdatedAt: true, deletedAt: true } });
    if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
    if (u.region === region) return;
    if (u.regionUpdatedAt) {
      const next = new Date(u.regionUpdatedAt.getTime() + REGION_CHANGE_DAYS * 24 * 3600_000);
      if (next > now)
        throw new DomainError(`You can change your region again from ${next.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.`, "rate_limited");
    }
    await tx.user.update({ where: { id: userId }, data: { region, regionUpdatedAt: now } });
    await audit(userId, "account.region", `user:${userId}`, {}, tx);
  });
}

/** Everything we hold about the person, as one JSON document. */
export async function exportAccountData(userId: string) {
  const u = await db.user.findUnique({
    where: { id: userId },
    include: {
      affiliations: true,
      proposals: { include: { bill: { select: { slug: true, title: true } }, clause: { select: { key: true, heading: true } } } },
      supports: { include: { proposal: { select: { id: true, bill: { select: { slug: true } } } } } },
      changeRequests: { include: { bill: { select: { slug: true } } } },
      billIdeas: true,
      follows: { include: { bill: { select: { slug: true, title: true } } } },
      notifications: true,
      reports: true,
      appeals: true,
      sponsorships: { include: { bill: { select: { slug: true, title: true } } } },
      billMemberships: { include: { bill: { select: { slug: true, title: true } } } },
      appointments: { include: { bill: { select: { slug: true, title: true } } } },
      checkRuns: { select: { id: true, clauseKey: true, engine: true, createdAt: true, bill: { select: { slug: true } } } },
      sessions: { select: { createdAt: true, expiresAt: true, mfaAt: true, mfaMethod: true } },
      recoveryCodes: { select: { createdAt: true, usedAt: true }, orderBy: { createdAt: "asc" } },
      clauseVotes: { include: { bill: { select: { slug: true, title: true } }, clause: { select: { key: true, num: true, heading: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
  const auditEvents = await db.auditEvent.findMany({ where: { actorId: userId }, orderBy: { seq: "asc" }, select: { seq: true, action: true, target: true, data: true, createdAt: true, hash: true } });
  await audit(userId, "account.export", `user:${userId}`);
  const phoneContact = u.phoneHash ? await db.phoneContact.findUnique({ where: { phoneHash: u.phoneHash }, include: { subscriptions: { include: { bill: { select: { slug: true, title: true } } } } } }) : null;
  const { ghanaCardHash: _c, phoneHash: _p, totpSecret: _t, ...profile } = u;
  const email = await emailDataForExport(userId);
  const login = await db.passwordLogin.findUnique({where:{userId}, select:{profileEnc:true}});
  const whatsapp = await db.whatsAppPreference.findUnique({where:{userId},select:{consentedAt:true,through:true}});
  return {
    whatsapp,
    registration: login ? JSON.parse(unseal(login.profileEnc)) : null,
    exportedAt: new Date().toISOString(),
    notice: "Ghazette keeps only coded fingerprints (keyed hashes) of your Ghana Card and phone numbers, never the numbers themselves, so they cannot be included here.",
    privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    profile: {
      id: profile.id, fullName: profile.fullName, region: profile.region, displayMode: profile.displayMode, role: profile.role,
      title: profile.title, organisation: profile.organisation, verifiedAt: profile.verifiedAt, createdAt: profile.createdAt,
      consentVersion: profile.consentVersion, consentedAt: profile.consentedAt, profilePublic: profile.profilePublic,
      regionUpdatedAt: profile.regionUpdatedAt,
    },
    affiliations: u.affiliations,
    proposals: u.proposals,
    clauseVotes: u.clauseVotes.map((v) => ({
      bill: v.bill.slug, billTitle: v.bill.title, clause: v.clause.key, section: v.clause.num, heading: v.clause.heading,
      stance: v.stance, reason: v.reason, channel: v.channel, createdAt: v.createdAt, updatedAt: v.updatedAt,
    })),
    endorsements: u.supports.map((s) => ({ proposalId: s.proposalId, bill: s.proposal.bill.slug, createdAt: s.createdAt })),
    changeRequests: u.changeRequests,
    aiChecksRun: u.checkRuns,
    billIdeas: u.billIdeas,
    sponsorships: u.sponsorships,
    billMemberships: u.billMemberships,
    draftingAppointments: u.appointments,
    follows: u.follows.map((f) => ({ bill: f.bill.slug, title: f.bill.title, createdAt: f.createdAt })),
    notifications: u.notifications,
    reportsFiled: u.reports,
    appeals: u.appeals,
    signedInSessions: u.sessions,
    twoFactorSignIn: {
      note: "The authenticator key and the recovery codes themselves are not included: the key is kept encrypted and the codes only as coded fingerprints, and putting them in a file would weaken your account.",
      enabled: !!u.totpEnabledAt,
      enabledAt: u.totpEnabledAt,
      recoveryCodes: u.recoveryCodes.map((r) => ({ createdAt: r.createdAt, usedAt: r.usedAt })),
    },
    auditTrailOfYourActions: auditEvents,
    smsAlerts: phoneContact
      ? {
          note: "To send SMS alerts we keep your number, encrypted, until you text STOP or delete your account.",
          number: safeUnseal(phoneContact.phoneEnc),
          consentVersion: phoneContact.consentVersion,
          consentedAt: phoneContact.consentedAt,
          bills: phoneContact.subscriptions.map((s) => ({ bill: s.bill.slug, title: s.bill.title, since: s.createdAt })),
        }
      : null,
    emailNotifications: email,
  };
}

function safeUnseal(v: string) {
  try { return unseal(v); } catch { return null; }
}

export async function deleteAccount(user: { id: string; role: string }, confirmation: string) {
  if (confirmation.trim().toUpperCase() !== "DELETE") throw new DomainError("Type DELETE to confirm.");
  if (OFFICIAL_ROLES.includes(user.role))
    throw new DomainError("Accounts that hold an office are closed by an administrator, so that official acts stay attributable. Please contact the platform administrator.", "forbidden");
  const binding = await db.affiliation.findFirst({ where: { userId: user.id, kind: { in: ["mp", "office"] }, verifiedAt: { not: null }, revokedAt: null } });
  if (binding)
    throw new DomainError("Members of Parliament and office holders are closed by the Clerk's office, so that sponsorships and official acts stay attributable. Please contact the Clerk's office.", "forbidden");

  return db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: user.id } });
    if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
    const now = new Date();

    // Endorsements of other people's proposals are personal opinions: remove them and fix the counts.
    const supports = await tx.support.findMany({ where: { userId: u.id, proposal: { authorId: { not: u.id } } }, select: { proposalId: true } });
    for (const s of supports) {
      await tx.support.delete({ where: { proposalId_userId: { proposalId: s.proposalId, userId: u.id } } });
      await tx.proposal.update({ where: { id: s.proposalId }, data: { supportCount: { decrement: u.verifiedAt ? 1 : 0 } } });
    }
    // Clause votes and their reasons are opinions too: removed, so they leave every result.
    const votes = await tx.clauseVote.deleteMany({ where: { userId: u.id } });
    // Proposals and replies that never reached the public record are deleted outright.
    // One that others have already replied to (it was public before a moderator returned it) stays,
    // hidden and anonymised, so deleting it does not take other people's replies with it.
    const unpublished = await tx.proposal.deleteMany({ where: { authorId: u.id, moderation: { in: ["held", "returned"] }, replies: { none: {} } } });

    await tx.notification.deleteMany({ where: { userId: u.id } });
    await deleteEmailData(tx, u.id);
    await tx.follow.deleteMany({ where: { userId: u.id } });
    await tx.session.deleteMany({ where: { userId: u.id } });
    await clearTwoFactor(tx, u.id);
    await tx.verificationChallenge.deleteMany({ where: { OR: [{ ghanaCardHash: u.ghanaCardHash }, { userId: u.id }] } });
    // SMS alerts and USSD sessions belong to the phone. Remove them unless someone else's live account
    // shares this phone (family phones are common), in which case the alerts are theirs too.
    await tx.passwordLogin.deleteMany({where:{userId:u.id}});
    await tx.whatsAppPreference.deleteMany({where:{userId:u.id}});
    const sharers = u.phoneHash ? await tx.user.count({ where: { phoneHash: u.phoneHash, deletedAt: null, id: { not: u.id } } }) : 0;
    if (u.phoneHash && !sharers) await deletePhoneData(tx, u.phoneHash);
    await tx.affiliation.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.billMember.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.appointment.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: now } });

    await tx.user.update({
      where: { id: u.id },
      data: {
        // Frees the Ghana Card: the person can verify again later and start a fresh account.
        ghanaCardHash: `deleted:${u.id}`,
        phoneHash: "",
        fullName: null,
        region: "",
        regionUpdatedAt: null,
        voteWindowAt: null,
        voteWindowCount: 0,
        title: null,
        organisation: null,
        displayMode: "region",
        role: "citizen",
        profilePublic: false,
        consentVersion: null,
        consentedAt: null,
        deletedAt: now,
      },
    });
    await audit(u.id, "account.delete", `user:${u.id}`, { endorsementsRemoved: supports.length, votesRemoved: votes.count, unpublishedProposalsRemoved: unpublished.count }, tx);
    return { endorsementsRemoved: supports.length, votesRemoved: votes.count, unpublishedProposalsRemoved: unpublished.count };
  });
}

/** Data minimisation: sign-in challenges (which hold the name from the identity check) and expired sessions. */
export async function purgeStaleIdentityData(now = new Date()) {
  const challenges = await db.verificationChallenge.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - CHALLENGE_RETENTION_MS) } } });
  const sessions = await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  return { challenges: challenges.count, sessions: sessions.count };
}

import QRCode from "qrcode";
import { db, type Tx } from "../db";
import { hmac, seal, unseal } from "../crypto";
import { DomainError } from "../errors";
import { OFFICIAL_ROLES } from "../privacy";
import { formatKey, newRecoveryCodes, newTotpSecret, normaliseRecoveryCode, otpauthUri, verifyTotp } from "../totp";
import { audit } from "./audit";

/**
 * Two-factor sign-in: after the Ghana Card SMS code, people who turned it on (and everyone who must)
 * enter a code from an authenticator app, or one of their one-time recovery codes.
 *
 * Required for the Clerk, the Speaker, House leadership, moderators, admins (OFFICIAL_ROLES), and for
 * verified MPs and office holders, because their accounts carry official powers. Optional for
 * everyone else. A session that needs the second step and has not passed it is not signed in.
 *
 * Setting it up, turning it off, new recovery codes, using a recovery code and an administrator's
 * reset are recorded in the audit log. Wrong codes are not; five in one session end that session.
 */
export const MAX_MFA_ATTEMPTS = 5;
/** How long a session may wait at the second step before the person has to start again. */
export const MFA_PENDING_TTL_MS = 15 * 60_000;
export const RECOVERY_CODE_COUNT = 10;

/** Pure policy: does this account have to use two-factor sign-in? `holdsOffice` = a verified, unrevoked MP or office affiliation. */
export function twoFactorRequired(user: { role: string }, holdsOffice: boolean): boolean {
  return OFFICIAL_ROLES.includes(user.role) || holdsOffice;
}

export async function requiresTwoFactor(userId: string): Promise<boolean> {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, affiliations: { where: { kind: { in: ["mp", "office"] }, verifiedAt: { not: null }, revokedAt: null }, select: { id: true }, take: 1 } },
  });
  return !!u && twoFactorRequired(u, u.affiliations.length > 0);
}

const hashRecovery = (code: string) => hmac(`recovery:${normaliseRecoveryCode(code)}`);

async function replaceRecoveryCodes(tx: Tx, userId: string) {
  const codes = newRecoveryCodes(RECOVERY_CODE_COUNT);
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecovery(c) })) });
  return codes;
}

/** Step 1 of setup: a new secret (replacing any unfinished one), with the QR code and the key to type. */
export async function beginTwoFactorSetup(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, fullName: true, deletedAt: true } });
  if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
  if (u.totpEnabledAt) throw new DomainError("Two-factor sign-in is already on for this account.", "conflict");
  const secret = newTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecret: seal(secret), totpLastStep: null } });
  // The label is what the app lists the entry as. Keep it short and free of anything sensitive.
  const uri = otpauthUri(secret, u.fullName ? u.fullName.split(/\s+/)[0] : "account");
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { key: formatKey(secret), uri, qr };
}

/**
 * Step 2 of setup: the first code from the app proves it was added. Turns two-factor on, marks the
 * current session as having passed it, and returns recovery codes (shown once).
 */
export async function confirmTwoFactorSetup(userId: string, code: string, sessionId?: string) {
  return db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true } });
    if (!u) throw new DomainError("Account not found.", "not_found");
    if (u.totpEnabledAt) throw new DomainError("Two-factor sign-in is already on for this account.", "conflict");
    if (!u.totpSecret) throw new DomainError("Start the setup again.");
    const step = verifyTotp(unseal(u.totpSecret), code);
    if (step === null) throw new DomainError("That code is not right. Check the time on your phone is set automatically, and enter the newest code.");
    const now = new Date();
    await tx.user.update({ where: { id: userId }, data: { totpEnabledAt: now, totpLastStep: step } });
    const codes = await replaceRecoveryCodes(tx, userId);
    // Other sessions now need the second step (they have none), so they stop counting as signed in.
    if (sessionId) await tx.session.updateMany({ where: { id: sessionId, userId }, data: { mfaAt: now, mfaMethod: "setup", mfaAttempts: 0 } });
    await audit(userId, "account.2fa.enabled", `user:${userId}`, { method: "totp" }, tx);
    return { recoveryCodes: codes };
  });
}

/**
 * The second sign-in step. Accepts an authenticator code or a recovery code. Wrong codes count
 * against the session; after MAX_MFA_ATTEMPTS the session is deleted and the person starts again.
 */
export async function verifySecondFactor(sessionId: string, input: string) {
  const s = await db.session.findUnique({ where: { id: sessionId }, include: { user: { select: { id: true, totpSecret: true, totpEnabledAt: true, totpLastStep: true } } } });
  if (!s || s.expiresAt < new Date()) throw new DomainError("Your sign-in has expired. Start again.");
  const u = s.user;
  if (!u.totpEnabledAt || !u.totpSecret) throw new DomainError("Two-factor sign-in is not set up for this account.");
  if (s.mfaAt) return { method: s.mfaMethod ?? "totp", recoveryCodesLeft: null as number | null };
  if (s.mfaAttempts >= MAX_MFA_ATTEMPTS) {
    await db.session.deleteMany({ where: { id: s.id } });
    throw new DomainError("Too many wrong codes. Sign in again.", "rate_limited");
  }

  const trimmed = input.trim();
  const now = new Date();
  if (/^\d[\d\s]*$/.test(trimmed)) {
    const step = verifyTotp(unseal(u.totpSecret), trimmed, { lastStep: u.totpLastStep });
    if (step !== null) {
      // Conditional update: two requests racing with the same code cannot both succeed.
      const won = await db.user.updateMany({ where: { id: u.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
      if (won.count === 1) {
        await db.session.update({ where: { id: s.id }, data: { mfaAt: now, mfaMethod: "totp", mfaAttempts: 0 } });
        return { method: "totp", recoveryCodesLeft: null };
      }
    }
  } else {
    const code = await db.recoveryCode.findFirst({ where: { userId: u.id, codeHash: hashRecovery(trimmed), usedAt: null } });
    if (code) {
      return db.$transaction(async (tx) => {
        const used = await tx.recoveryCode.updateMany({ where: { id: code.id, usedAt: null }, data: { usedAt: now } });
        if (used.count !== 1) throw new DomainError("That recovery code has already been used.");
        await tx.session.update({ where: { id: s.id }, data: { mfaAt: now, mfaMethod: "recovery", mfaAttempts: 0 } });
        const left = await tx.recoveryCode.count({ where: { userId: u.id, usedAt: null } });
        await audit(u.id, "account.2fa.recovery_used", `user:${u.id}`, { remaining: left }, tx);
        return { method: "recovery", recoveryCodesLeft: left };
      });
    }
  }

  const attempts = s.mfaAttempts + 1;
  if (attempts >= MAX_MFA_ATTEMPTS) {
    await db.session.deleteMany({ where: { id: s.id } });
    throw new DomainError("Too many wrong codes. Sign in again.", "rate_limited");
  }
  await db.session.update({ where: { id: s.id }, data: { mfaAttempts: attempts } });
  throw new DomainError(`That code is not right. ${MAX_MFA_ATTEMPTS - attempts} ${MAX_MFA_ATTEMPTS - attempts === 1 ? "try" : "tries"} left.`);
}

/** Check a current authenticator code for a sensitive change (new recovery codes, turning it off). */
async function confirmCurrentCode(userId: string, code: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true } });
  if (!u?.totpEnabledAt || !u.totpSecret) throw new DomainError("Two-factor sign-in is not on for this account.");
  const step = verifyTotp(unseal(u.totpSecret), code, { lastStep: u.totpLastStep });
  if (step === null) throw new DomainError("That code is not right. Enter the newest code from your authenticator app.");
  const won = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
  if (won.count !== 1) throw new DomainError("That code was just used. Wait for the next one.");
}

export async function regenerateRecoveryCodes(userId: string, code: string) {
  await confirmCurrentCode(userId, code);
  return db.$transaction(async (tx) => {
    const codes = await replaceRecoveryCodes(tx, userId);
    await audit(userId, "account.2fa.recovery_regenerated", `user:${userId}`, {}, tx);
    return { recoveryCodes: codes };
  });
}

/** Turn it off. Only for accounts that do not have to use it. */
export async function disableTwoFactor(userId: string, code: string) {
  if (await requiresTwoFactor(userId))
    throw new DomainError("Two-factor sign-in is required for accounts that hold an office or a seat, so it cannot be turned off.", "forbidden");
  await confirmCurrentCode(userId, code);
  await db.$transaction(async (tx) => {
    await clearTwoFactor(tx, userId);
    await audit(userId, "account.2fa.disabled", `user:${userId}`, {}, tx);
  });
}

/** Remove the secret and recovery codes (used when turning it off, by a reset, and by account deletion). */
export async function clearTwoFactor(tx: Tx, userId: string) {
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } });
}

/**
 * For someone who lost both their phone and their recovery codes. An administrator can reset anyone
 * else; the Clerk can reset anyone but an administrator. The person's sessions are ended, and if they
 * must use two-factor, they set it up again the next time they sign in with their Ghana Card.
 * Check who they are (in person or by the Clerk's usual procedure) before resetting.
 */
export async function resetTwoFactor(actor: { id: string; role: string }, targetId: string, reason: string) {
  if (actor.role !== "admin" && actor.role !== "clerk") throw new DomainError("Only an administrator or the Clerk can reset two-factor sign-in.", "forbidden");
  if (actor.id === targetId) throw new DomainError("You cannot reset your own two-factor sign-in. Use a recovery code, or ask another administrator.", "forbidden");
  const why = reason.trim();
  if (why.length < 5) throw new DomainError("Give a reason for the record, e.g. how you confirmed who they are.");
  await db.$transaction(async (tx) => {
    const t = await tx.user.findUnique({ where: { id: targetId }, select: { role: true, totpEnabledAt: true, deletedAt: true } });
    if (!t || t.deletedAt) throw new DomainError("Account not found.", "not_found");
    if (t.role === "admin" && actor.role !== "admin") throw new DomainError("Only an administrator can reset an administrator's two-factor sign-in.", "forbidden");
    if (!t.totpEnabledAt) throw new DomainError("Two-factor sign-in is not on for this account.");
    await clearTwoFactor(tx, targetId);
    await tx.session.deleteMany({ where: { userId: targetId } });
    await audit(actor.id, "account.2fa.reset", `user:${targetId}`, { reason: why.slice(0, 300) }, tx);
  });
}

/** For the account page and the data export. Never includes the secret or the codes. */
export async function twoFactorStatus(userId: string) {
  const [u, left, used, required] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } }),
    db.recoveryCode.count({ where: { userId, usedAt: null } }),
    db.recoveryCode.findMany({ where: { userId, usedAt: { not: null } }, select: { usedAt: true }, orderBy: { usedAt: "asc" } }),
    requiresTwoFactor(userId),
  ]);
  return { enabled: !!u?.totpEnabledAt, enabledAt: u?.totpEnabledAt ?? null, required, recoveryCodesLeft: left, recoveryCodesUsedAt: used.map((r) => r.usedAt!) };
}

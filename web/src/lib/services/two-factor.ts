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

/** A session that signed in with a recovery code this recently may move to a new phone without more proof. */
export const RECOVERY_REPLACE_WINDOW_MS = 15 * 60_000;

/**
 * Step 1 of setup: a new key, with the QR code and the key to type.
 *
 * When two-factor is already on, this is moving to a new phone: the new key waits in
 * totpPendingSecret, and the old one keeps working until the new one is confirmed. That needs proof:
 * a current code from the old app or a recovery code (`proof`), unless this session signed in with a
 * recovery code in the last 15 minutes (someone who lost their phone).
 */
export async function beginTwoFactorSetup(userId: string, opts: { sessionId?: string; proof?: string } = {}) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, fullName: true, deletedAt: true } });
  if (!u || u.deletedAt) throw new DomainError("Account not found.", "not_found");
  const secret = newTotpSecret();
  if (u.totpEnabledAt) {
    if (!opts.sessionId) throw new DomainError("Sign in again to move to a new phone.", "forbidden");
    const s = await db.session.findUnique({ where: { id: opts.sessionId }, select: { mfaAt: true, mfaMethod: true } });
    const recentRecovery = s?.mfaMethod === "recovery" && !!s.mfaAt && s.mfaAt.getTime() > Date.now() - RECOVERY_REPLACE_WINDOW_MS;
    if (!recentRecovery) {
      if (!opts.proof?.trim()) throw new DomainError("Enter a code from your current authenticator app, or one of your recovery codes.");
      await confirmCurrentCode(userId, opts.sessionId, opts.proof, { allowRecovery: true });
    }
    await db.user.update({ where: { id: userId }, data: { totpPendingSecret: seal(secret) } });
  } else {
    await db.user.update({ where: { id: userId }, data: { totpSecret: seal(secret), totpLastStep: null } });
  }
  // The label is what the app lists the entry as. Keep it short and free of anything sensitive.
  const uri = otpauthUri(secret, u.fullName ? u.fullName.split(/\s+/)[0] : "account");
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { key: formatKey(secret), uri, qr };
}

/**
 * Step 2 of setup: the first code from the app proves it was added. Turns two-factor on (or swaps in
 * the new phone's key), marks the current session as having passed it, makes every other session
 * ask again, and returns new recovery codes (shown once).
 */
export async function confirmTwoFactorSetup(userId: string, code: string, sessionId?: string) {
  return db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpPendingSecret: true, totpEnabledAt: true } });
    if (!u) throw new DomainError("Account not found.", "not_found");
    const replacing = !!u.totpEnabledAt;
    const pending = replacing ? u.totpPendingSecret : u.totpSecret;
    if (!pending) throw new DomainError("Start the setup again.");
    const step = verifyTotp(unseal(pending), code);
    if (step === null) throw new DomainError("That code is not right. Check the time on your phone is set automatically, and enter the newest code.");
    const now = new Date();
    await tx.user.update({ where: { id: userId }, data: { totpSecret: pending, totpPendingSecret: null, totpEnabledAt: now, totpLastStep: step } });
    const codes = await replaceRecoveryCodes(tx, userId);
    await tx.session.updateMany({ where: { userId, ...(sessionId ? { id: { not: sessionId } } : {}) }, data: { mfaAt: null, mfaMethod: null } });
    if (sessionId) await tx.session.updateMany({ where: { id: sessionId, userId }, data: { mfaAt: now, mfaMethod: "setup", mfaAttempts: 0 } });
    await audit(userId, replacing ? "account.2fa.replaced" : "account.2fa.enabled", `user:${userId}`, { method: "totp" }, tx);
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
  await reserveAttempt(s.id);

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

  return wrongCode(s.id);
}

/**
 * Take one of the session's MAX_MFA_ATTEMPTS before checking a code. One conditional UPDATE, so
 * concurrent requests cannot all read the same count and get more guesses between them.
 */
async function reserveAttempt(sessionId: string) {
  const r = await db.session.updateMany({ where: { id: sessionId, mfaAttempts: { lt: MAX_MFA_ATTEMPTS } }, data: { mfaAttempts: { increment: 1 } } });
  if (r.count !== 1) {
    await db.session.deleteMany({ where: { id: sessionId } });
    throw new DomainError("Too many wrong codes. Sign in again.", "rate_limited");
  }
}

async function wrongCode(sessionId: string, what = "That code is not right."): Promise<never> {
  const s = await db.session.findUnique({ where: { id: sessionId }, select: { mfaAttempts: true } });
  const left = MAX_MFA_ATTEMPTS - (s?.mfaAttempts ?? MAX_MFA_ATTEMPTS);
  if (left <= 0) {
    await db.session.deleteMany({ where: { id: sessionId } });
    throw new DomainError("Too many wrong codes. Sign in again.", "rate_limited");
  }
  throw new DomainError(`${what} ${left} ${left === 1 ? "try" : "tries"} left.`);
}

const clearAttempts = (sessionId: string) => db.session.updateMany({ where: { id: sessionId }, data: { mfaAttempts: 0 } });

/**
 * Proof for a sensitive change (new recovery codes, turning it off, moving to a new phone): a current
 * authenticator code, or (where `allowRecovery`) an unused recovery code, which is then used up.
 * Wrong guesses count against the session like at sign-in.
 */
async function confirmCurrentCode(userId: string, sessionId: string, code: string, opts: { allowRecovery?: boolean } = {}) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true } });
  if (!u?.totpEnabledAt || !u.totpSecret) throw new DomainError("Two-factor sign-in is not on for this account.");
  await reserveAttempt(sessionId);
  const trimmed = code.trim();
  if (opts.allowRecovery && !/^\d[\d\s]*$/.test(trimmed)) {
    const used = await db.recoveryCode.updateMany({ where: { userId, codeHash: hashRecovery(trimmed), usedAt: null }, data: { usedAt: new Date() } });
    if (used.count === 1) {
      const left = await db.recoveryCode.count({ where: { userId, usedAt: null } });
      await audit(userId, "account.2fa.recovery_used", `user:${userId}`, { remaining: left });
      await clearAttempts(sessionId);
      return;
    }
    return wrongCode(sessionId, "That recovery code is not right or was already used.");
  }
  const step = verifyTotp(unseal(u.totpSecret), trimmed, { lastStep: u.totpLastStep });
  if (step === null) return wrongCode(sessionId, "That code is not right. Enter the newest code from your authenticator app.");
  const won = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
  if (won.count !== 1) return wrongCode(sessionId, "That code was just used. Wait for the next one.");
  await clearAttempts(sessionId);
}

export async function regenerateRecoveryCodes(userId: string, sessionId: string, code: string) {
  await confirmCurrentCode(userId, sessionId, code);
  return db.$transaction(async (tx) => {
    const codes = await replaceRecoveryCodes(tx, userId);
    await audit(userId, "account.2fa.recovery_regenerated", `user:${userId}`, {}, tx);
    return { recoveryCodes: codes };
  });
}

/** Turn it off. Only for accounts that do not have to use it. */
export async function disableTwoFactor(userId: string, sessionId: string, code: string) {
  if (await requiresTwoFactor(userId))
    throw new DomainError("Two-factor sign-in is required for accounts that hold an office or a seat, so it cannot be turned off.", "forbidden");
  await confirmCurrentCode(userId, sessionId, code);
  await db.$transaction(async (tx) => {
    await clearTwoFactor(tx, userId);
    // Approvals given under the old key do not carry over to a key set up later.
    await tx.session.updateMany({ where: { userId }, data: { mfaAt: null, mfaMethod: null } });
    await audit(userId, "account.2fa.disabled", `user:${userId}`, {}, tx);
  });
}

/** Remove the secret and recovery codes (used when turning it off, by a reset, and by account deletion). */
export async function clearTwoFactor(tx: Tx, userId: string) {
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.user.update({ where: { id: userId }, data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null } });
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

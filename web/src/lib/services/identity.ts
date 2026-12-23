import { db } from "../db";
import { hmac, otpCode, randomToken, safeEqual, sha256 } from "../crypto";
import { DomainError } from "../errors";
import { DISPLAY_MODES, type DisplayMode } from "../domain";
import { GHANA_CARD_RE, identityProvider, normaliseCard, normalisePhone } from "../identity/provider";
import { audit } from "./audit";
import { PRIVACY_NOTICE_VERSION } from "../privacy";
import { MFA_PENDING_TTL_MS, twoFactorRequired } from "./two-factor";

const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 3600_000;

/** Step 1: check the card with the identity provider and send a one-time code. */
export async function startVerification(cardInput: string, phoneInput: string, consent = false) {
  const pin = normaliseCard(cardInput);
  if (!GHANA_CARD_RE.test(pin)) throw new DomainError("Enter a Ghana Card number like GHA-123456789-0.");
  const phone = normalisePhone(phoneInput);
  if (!phone) throw new DomainError("Enter a Ghanaian mobile number, e.g. 024 000 0000.");
  // Consent under the Data Protection Act is needed before an account is created, and again when
  // the privacy notice changes. Checked before the card goes to the identity provider.
  if (!consent) {
    const existing = await db.user.findUnique({ where: { ghanaCardHash: hmac(pin) }, select: { consentVersion: true } });
    if (!existing || existing.consentVersion !== PRIVACY_NOTICE_VERSION)
      throw new DomainError("Please read the privacy notice and tick the box to agree before you continue.");
  }

  const provider = identityProvider();
  if(!provider.exposesCodes && await db.verificationChallenge.count({where:{
    createdAt:{gte:new Date(Date.now()-CHALLENGE_TTL_MS)},OR:[{ghanaCardHash:hmac(pin)},{phoneHash:hmac(phone)}]
  }})>=5)throw new DomainError("Please wait before requesting another code.","rate_limited");
  const record = await provider.lookupCard(pin,phone);
  if (!record) throw new DomainError("We could not verify this Ghana Card with the National Identification Authority.");

  const code = otpCode();
  const challenge = await db.verificationChallenge.create({
    data: {
      ghanaCardHash: hmac(pin),
      phoneHash: hmac(phone),
      region: record.region,
      fullName: record.fullName,
      consentVersion: consent ? PRIVACY_NOTICE_VERSION : null,
      codeHash: hmac(code),
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    },
  });
  await provider.sendOtp(phone, code);
  return { challengeId: challenge.id, devCode: provider.exposesCodes ? code : undefined };
}

/** Step 2: confirm the code. Creates the account on first sign-in and returns a session token. */
export async function completeVerification(challengeId: string, code: string) {
  const ch = await db.verificationChallenge.findUnique({ where: { id: challengeId } });
  if (!ch || ch.completedAt || ch.expiresAt < new Date()) throw new DomainError("This code has expired. Start again.");
  if (ch.attempts >= MAX_ATTEMPTS) throw new DomainError("Too many attempts. Start again.", "rate_limited");
  if (!safeEqual(ch.codeHash, hmac(code.trim()))) {
    await db.verificationChallenge.update({ where: { id: ch.id }, data: { attempts: { increment: 1 } } });
    throw new DomainError("That code is not right. Check the SMS and try again.");
  }
  const claimed=await db.verificationChallenge.updateMany({where:{id:ch.id,completedAt:null,attempts:{lt:MAX_ATTEMPTS},expiresAt:{gt:new Date()}},data:{completedAt:new Date()}});
  if(!claimed.count)throw new DomainError("This code has expired. Start again.");

  let user = await db.user.findUnique({ where: { ghanaCardHash: ch.ghanaCardHash } });
  const isNew = !user;
  if (!user) {
    if (!ch.consentVersion) throw new DomainError("Please agree to the privacy notice to create an account.");
    user = await db.user.create({
      data: { ghanaCardHash: ch.ghanaCardHash, phoneHash: ch.phoneHash, region: ch.region, fullName: ch.fullName, consentVersion: ch.consentVersion, consentedAt: new Date() },
    });
    await audit(user.id, "user.verified", `user:${user.id}`, { region: ch.region, consent: ch.consentVersion });
  } else if (ch.consentVersion && user.consentVersion !== ch.consentVersion) {
    user = await db.user.update({ where: { id: user.id }, data: { consentVersion: ch.consentVersion, consentedAt: new Date() } });
    await audit(user.id, "account.consent", `user:${user.id}`, { version: ch.consentVersion });
  }
  const token = await createSession(user.id);
  // Officials, MPs and anyone who turned two-factor on still have a second step before they are signed in.
  const state = await sessionState(token);
  return { token, isNew, userId: user.id, next: state?.needs ?? null };
}

/** `mfaMethod` marks the session as past the two-factor step from the start (demo-mode accounts only). */
export async function createSession(userId: string, opts: { mfaMethod?: "demo" } = {}): Promise<string> {
  const token = randomToken();
  const mfa = opts.mfaMethod ? { mfaAt: new Date(), mfaMethod: opts.mfaMethod } : {};
  await db.session.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS), ...mfa } });
  return token;
}

/**
 * What a session cookie stands for. `needs` is the two-factor step still missing: "verify" (enter a
 * code), "setup" (the account must use two-factor and has not set it up yet), or null (signed in).
 * A session waiting at that step longer than MFA_PENDING_TTL_MS counts as expired.
 */
export async function sessionState(token: string | undefined, now = new Date()) {
  if (!token) return null;
  const s = await db.session.findUnique({
    where: { id: sha256(token) },
    include: { user: { include: { affiliations: { where: { kind: { in: ["mp", "office"] }, verifiedAt: { not: null }, revokedAt: null }, select: { id: true }, take: 1 } } } },
  });
  if (!s || s.expiresAt < now || s.user.deletedAt) return null;
  // The encrypted authenticator key never travels with the signed-in user object.
  const { affiliations, ...rest } = s.user;
  const user = { ...rest, totpSecret: null };
  const required = twoFactorRequired(user, affiliations.length > 0);
  const needs: "verify" | "setup" | null = s.mfaAt ? null : user.totpEnabledAt ? "verify" : required ? "setup" : null;
  if (needs && s.createdAt.getTime() < now.getTime() - MFA_PENDING_TTL_MS) return null;
  return { sessionId: s.id, user, needs, required, mfaMethod: s.mfaMethod, mfaAt: s.mfaAt };
}

/** The signed-in user, or null (also null while the two-factor step is still missing). */
export async function userForToken(token: string | undefined) {
  const st = await sessionState(token);
  return st && !st.needs ? st.user : null;
}

export async function endSession(token: string | undefined) {
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
}

export async function setDisplayMode(userId: string, mode: string) {
  if (!DISPLAY_MODES.includes(mode as DisplayMode)) throw new DomainError("Unknown display option.");
  await db.user.update({ where: { id: userId }, data: { displayMode: mode } });
}

import { db } from "../db";
import { hmac, otpCode, randomToken, safeEqual, sha256 } from "../crypto";
import { DomainError } from "../errors";
import { DISPLAY_MODES, type DisplayMode } from "../domain";
import { GHANA_CARD_RE, identityProvider, normaliseCard, normalisePhone } from "../identity/provider";
import { audit } from "./audit";

const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 3600_000;

/** Step 1: check the card with the identity provider and send a one-time code. */
export async function startVerification(cardInput: string, phoneInput: string) {
  const pin = normaliseCard(cardInput);
  if (!GHANA_CARD_RE.test(pin)) throw new DomainError("Enter a Ghana Card number like GHA-123456789-0.");
  const phone = normalisePhone(phoneInput);
  if (!phone) throw new DomainError("Enter a Ghanaian mobile number, e.g. 024 000 0000.");

  const provider = identityProvider();
  const record = await provider.lookupCard(pin);
  if (!record) throw new DomainError("We could not verify this Ghana Card with the National Identification Authority.");

  const code = otpCode();
  const challenge = await db.verificationChallenge.create({
    data: {
      ghanaCardHash: hmac(pin),
      phoneHash: hmac(phone),
      region: record.region,
      fullName: record.fullName,
      codeHash: sha256(code),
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
  if (!safeEqual(ch.codeHash, sha256(code.trim()))) {
    await db.verificationChallenge.update({ where: { id: ch.id }, data: { attempts: { increment: 1 } } });
    throw new DomainError("That code is not right. Check the SMS and try again.");
  }
  await db.verificationChallenge.update({ where: { id: ch.id }, data: { completedAt: new Date() } });

  let user = await db.user.findUnique({ where: { ghanaCardHash: ch.ghanaCardHash } });
  const isNew = !user;
  if (!user) {
    user = await db.user.create({
      data: { ghanaCardHash: ch.ghanaCardHash, phoneHash: ch.phoneHash, region: ch.region, fullName: ch.fullName },
    });
    await audit(user.id, "user.verified", `user:${user.id}`, { region: ch.region });
  }
  const token = await createSession(user.id);
  return { token, isNew, userId: user.id };
}

export async function createSession(userId: string): Promise<string> {
  const token = randomToken();
  await db.session.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS) } });
  return token;
}

export async function userForToken(token: string | undefined) {
  if (!token) return null;
  const s = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!s || s.expiresAt < new Date()) return null;
  return s.user;
}

export async function endSession(token: string | undefined) {
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
}

export async function setDisplayMode(userId: string, mode: string) {
  if (!DISPLAY_MODES.includes(mode as DisplayMode)) throw new DomainError("Unknown display option.");
  await db.user.update({ where: { id: userId }, data: { displayMode: mode } });
}

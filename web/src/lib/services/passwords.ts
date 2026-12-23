import { scrypt } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { hmac, randomToken, safeEqual, seal } from "../crypto";
import { DomainError } from "../errors";
import { CONSTITUENCIES } from "../constituencies";
import { REGIONS } from "../domain";
import { normaliseCard, normalisePhone } from "../identity/provider";
import { PRIVACY_NOTICE_VERSION } from "../privacy";
import { audit } from "./audit";

const name = z.string().trim().min(1).max(100);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const phone = z
  .string()
  .trim()
  .max(24)
  .regex(/^(?:\+?233|0)[\d -]+$/)
  .transform(normalisePhone)
  .pipe(z.string());
const nia = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^(?:GHA-?)?\d{9}-?\d$/)
  .transform(normaliseCard);
const password = z.string().min(12).max(128);
const registration = z.object({
  firstName: name,
  lastName: name,
  constituency: name,
  region: z.enum(REGIONS),
  dob: z.iso.date().refine((d) => d > "0000-12-31" && d < new Date().toISOString().slice(0, 10)),
  nia: z.union([z.literal(""), nia]).optional(),
  email,
  phone,
  password,
  consent: z.literal("on"),
});
const credentials = z.discriminatedUnion("method", [
  z.object({ method: z.literal("email"), email, password }),
  z.object({ method: z.literal("nia"), nia, phone, password }),
]);

// Bound simultaneous memory-hard hashes per process.
let active = 0;
async function derive(value: string, salt: string) {
  if (active >= 4) throw new DomainError("Sign-in is busy. Please retry shortly.", "rate_limited");
  active++;
  try {
    return await new Promise<string>((resolve, reject) =>
      scrypt(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
        err ? reject(err) : resolve(key.toString("hex")),
      ),
    );
  } finally {
    active--;
  }
}
export const loginKey = (type: string, value: string) => hmac("login:" + type + ":" + value);

export async function hashPassword(value: string, temporary = false) {
  const salt = randomToken(16);
  const digest = await derive(value, temporary ? "bootstrap:" + salt : salt);
  return [temporary ? "bootstrap1" : "s1", salt, digest].join(":");
}

export async function register(input: unknown) {
  const parsed = registration.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0];
    throw new DomainError(
      (
        {
          dob: "Enter a valid birth date in the past.",
          phone: "Enter a Ghanaian phone number.",
          nia: "Enter a valid Ghana Card number or leave it blank.",
          password: "Use 12 to 128 characters.",
          email: "Enter a valid email address.",
          consent: "Please accept the privacy notice.",
        } as Record<string, string>
      )[String(field)] ?? "Check your name, region and constituency.",
    );
  }
  const d = parsed.data;
  if (!CONSTITUENCIES[d.region].includes(d.constituency)) {
    throw new DomainError("Select a constituency in your chosen region.");
  }
  const passwordHash = await hashPassword(d.password);
  const profileEnc = seal(
    JSON.stringify({
      firstName: d.firstName,
      lastName: d.lastName,
      dob: d.dob,
      constituency: d.constituency,
      email: d.email,
      phone: d.phone,
    }),
  );
  try {
    return await db.$transaction(async (tx) => {
      // Never bind unverified input to legacy NIA, SMS or USSD identities.
      const u = await tx.user.create({
        data: {
          ghanaCardHash: "pending:" + randomToken(),
          phoneHash: "pending:" + randomToken(),
          verifiedAt: null,
          profilePublic: false,
          fullName: d.firstName + " " + d.lastName,
          region: d.region,
          consentVersion: PRIVACY_NOTICE_VERSION,
          consentedAt: new Date(),
          login: {
            create: {
              profileEnc,
              passwordHash,
              emailKey: loginKey("email", d.email),
              phoneKey: loginKey("phone", d.phone),
              niaKey: d.nia ? loginKey("nia", d.nia) : null,
            },
          },
        },
        select: { id: true },
      });
      await audit(u.id, "account.registered", "user:" + u.id, { consent: PRIVACY_NOTICE_VERSION }, tx);
      return u.id;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new DomainError("Those details are already registered. Try signing in.", "conflict");
    throw e;
  }
}

export async function authenticate(input: unknown, replacement?: unknown) {
  const invalid = new DomainError("Sign-in failed. Check your details or try again later.");
  const parsed = credentials.safeParse(input);
  if (!parsed.success) throw invalid;
  const d = parsed.data;
  const login = await db.passwordLogin.findUnique({
    where: d.method === "email" ? { emailKey: loginKey("email", d.email) } : { niaKey: loginKey("nia", d.nia) },
    include: { user: { select: { deletedAt: true } } },
  });
  if (login?.lockedUntil && login.lockedUntil > new Date()) throw invalid;
  const [scheme, salt, expected] = login?.passwordHash.split(":") ?? [];
  const temporary = scheme === "bootstrap1";
  const hash = await derive(d.password, temporary ? "bootstrap:" + salt : (salt ?? randomToken(16)));
  if (!login || login.user.deletedAt) throw invalid;
  const where = { userId: login.userId };
  if (!safeEqual(hash, expected) || (d.method === "nia" && !safeEqual(login.phoneKey, loginKey("phone", d.phone)))) {
    const row = await db.passwordLogin.update({ where, data: { failures: { increment: 1 } } });
    if (row.failures >= 8)
      await db.passwordLogin.updateMany({
        where: { ...where, failures: { gte: 8 } },
        data: { failures: 0, lockedUntil: new Date(Date.now() + 900000) },
      });
    throw invalid;
  }
  if (temporary) {
    // The temporary password alone must never establish a session.
    if (replacement == null) return null;
    const parsedPassword = password.safeParse(replacement);
    if (!parsedPassword.success || parsedPassword.data === d.password)
      throw new DomainError("Choose a different password of 12 to 128 characters.");
    const passwordHash = await hashPassword(parsedPassword.data);
    await db.$transaction(async (tx) => {
      const changed = await tx.passwordLogin.updateMany({
        where: { ...where, passwordHash: login.passwordHash, user: { role: "admin", deletedAt: null } },
        data: { passwordHash, failures: 0, lockedUntil: null },
      });
      if (!changed.count) throw invalid;
      await tx.session.deleteMany({ where });
      await audit(login.userId, "admin.password_replaced", "user:" + login.userId, {}, tx);
    });
  } else {
    if (scheme !== "s1") throw invalid;
    await db.passwordLogin.update({ where, data: { failures: 0, lockedUntil: null } });
  }
  return login.userId;
}

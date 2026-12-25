import { z } from "zod";
import { db } from "../src/lib/db";
import { randomToken, seal } from "../src/lib/crypto";
import { audit } from "../src/lib/services/audit";
import { hashPassword, loginKey } from "../src/lib/services/passwords";

export class BootstrapConfigError extends Error {}

export async function provisionAdmin(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_ENV !== "production" || env.ADMIN_BOOTSTRAP_ENABLED !== "true") return "disabled";
  return db.$transaction(async (tx) => {
    // Serialise concurrent production builds. The audit marker survives demotion.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7011771106::bigint)`;
    if (
      (await tx.auditEvent.findFirst({ where: { action: "admin.bootstrapped" }, select: { seq: true } })) ||
      (await tx.user.findFirst({ where: { role: "admin" }, select: { id: true } }))
    )
      return "already configured";
    const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(env.ADMIN_EMAIL);
    const password = z
      .string()
      .min(16)
      .max(128)
      .refine((v) => v.trim().length >= 16)
      .safeParse(env.ADMIN_PASSWORD);
    if (!email.success) throw new BootstrapConfigError("Set ADMIN_EMAIL to a valid email address in Production.");
    if (!password.success) throw new BootstrapConfigError("Set ADMIN_PASSWORD to a 16–128 character password in Production.");
    const emailKey = loginKey("email", email.data);
    const passwordHash = await hashPassword(password.data, true);
    if (await tx.passwordLogin.findUnique({ where: { emailKey }, select: { userId: true } }))
      throw new BootstrapConfigError("ADMIN_EMAIL already belongs to an account. Use a fresh administrator address.");
    const admin = await tx.user.create({
      data: {
        role: "admin",
        fullName: "Ghazette Administrator",
        region: "Unspecified",
        profilePublic: false,
        verifiedAt: null,
        phoneHash: "admin:" + randomToken(),
        ghanaCardHash: "admin:" + randomToken(),
        login: {
          create: {
            emailKey,
            phoneKey: "admin:" + randomToken(),
            passwordHash,
            profileEnc: seal(JSON.stringify({ email: email.data })),
          },
        },
      },
      select: { id: true },
    });
    await audit(null, "admin.bootstrapped", "user:" + admin.id, {}, tx);
    return "created";
  });
}

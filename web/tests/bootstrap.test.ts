import { beginTwoFactorSetup, confirmTwoFactorSetup } from "@/lib/services/two-factor";
import { totpCode } from "@/lib/totp";
import { adminOverview } from "@/lib/services/admin";
import { beforeEach, expect, it } from "vitest";
import { randomToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { provisionAdmin } from "../scripts/provision-admin";
import { authenticate, register } from "@/lib/services/passwords";
import { createSession, sessionState } from "@/lib/services/identity";
import { reset } from "./fixtures";

const env = {
  NODE_ENV: "test",
  VERCEL_ENV: "production",
  ADMIN_BOOTSTRAP_ENABLED: "true",
  ADMIN_EMAIL: "first@example.org",
  ADMIN_PASSWORD: randomToken(),
} as const;
const input = { method: "email", email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD };
beforeEach(reset);
it("runs only for an explicitly enabled production build with valid credentials", async () => {
  expect(await provisionAdmin({ ...env, VERCEL_ENV: "preview" })).toBe("disabled");
  expect(await provisionAdmin({ ...env, ADMIN_BOOTSTRAP_ENABLED: "false" })).toBe("disabled");
  await expect(provisionAdmin({ ...env, ADMIN_PASSWORD: "short" })).rejects.toThrow(/ADMIN_PASSWORD/);
  await expect(provisionAdmin({ ...env, ADMIN_EMAIL: "" })).rejects.toThrow(/ADMIN_EMAIL/);
  expect(await db.user.count()).toBe(0);
});
it("refuses to promote a self-registered account", async () => {
  const id = await register({
    ...input,
    firstName: "Test",
    lastName: "User",
    region: "Ashanti",
    constituency: "Asokwa",
    dob: "1990-01-01",
    phone: "0240000000",
    consent: "on",
  });
  await expect(provisionAdmin(env)).rejects.toThrow(/fresh/);
  expect((await db.user.findUniqueOrThrow({ where: { id } })).role).toBe("citizen");
});
it("creates exactly one administrator and requires password replacement before MFA", async () => {
  expect((await Promise.all([provisionAdmin(env), provisionAdmin(env)])).sort()).toEqual([
    "already configured",
    "created",
  ]);
  expect(await provisionAdmin({ ...env, ADMIN_PASSWORD: undefined })).toBe("already configured");
  expect(await authenticate(input)).toBeNull();
  await expect(authenticate(input, input.password)).rejects.toThrow(/different/);
  expect(await db.session.count()).toBe(0);
  const replacement = randomToken();
  const id = await authenticate(input, replacement);
  expect(id).toBeTruthy();
  const token = await createSession(id!);
  const session = (await sessionState(token))!;
  expect(session.needs).toBe("setup");
  await expect(adminOverview(id!,session.sessionId)).rejects.toThrow(/Administrator/);
  const { uri } = await beginTwoFactorSetup(id!,{sessionId:session.sessionId});
  const code = totpCode(new URL(uri).searchParams.get("secret")!);
  await confirmTwoFactorSetup(id!,code,session.sessionId);
  expect((await adminOverview(id!,session.sessionId)).accounts).toBe(1);
  expect(await provisionAdmin({ ...env, ADMIN_PASSWORD: randomToken() })).toBe("already configured");
  await expect(authenticate(input)).rejects.toThrow(/failed/);
  expect(await authenticate({ ...input, password: replacement })).toBe(id);
  await db.user.update({ where: { id: id! }, data: { role: "citizen" } });
  expect(await provisionAdmin(env)).toBe("already configured");
});

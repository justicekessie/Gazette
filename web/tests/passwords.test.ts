import { beforeEach, expect, it } from "vitest";
import { reset } from "./fixtures";
import { register, authenticate } from "@/lib/services/passwords";
import { adminOverview } from "@/lib/services/admin";
import { createSession, sessionState } from "@/lib/services/identity";
import { exportAccountData, deleteAccount } from "@/lib/services/account";
import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";

const input = {
  firstName: "Ama",
  lastName: "Mensah",
  dob: "1995-02-15",
  region: "Ashanti",
  constituency: "Asokwa",
  phone: "0240000000",
  email: "Ama@example.org",
  password: "sample-long-password",
  consent: "on",
};
const nia = "GHA-123456789-0";
beforeEach(reset);
it("registers without NIA, signs in by email and erases credentials on deletion", async () => {
  const id = await register({ ...input, role: "admin" });
  expect(await authenticate({ method: "email", email: "ama@example.org", password: input.password })).toBe(id);
  const u = await db.user.findUniqueOrThrow({ where: { id } });
  expect(u.role).toBe("citizen");
  expect(u.verifiedAt).toBeNull();
  expect(u.phoneHash).not.toBe(hmac(input.phone));
  const data = await exportAccountData(id);
  expect(data.registration.constituency).toBe(input.constituency);
  expect(JSON.stringify(data)).not.toContain(input.password);
  await expect(register({ ...input, email: "ama@example.org" })).rejects.toThrow(/registered/);
  await deleteAccount(u, "DELETE");
  await expect(authenticate({ ...input, method: "email" })).rejects.toThrow(/failed/);
});
it("requires matching NIA, phone and password and separates unverified identities", async () => {
  const id = await register({ ...input, nia });
  const d = { method: "nia", nia: "1234567890", phone: "+233240000000", password: input.password };
  expect(await authenticate(d)).toBe(id);
  expect(await db.user.findUnique({ where: { ghanaCardHash: hmac(nia) } })).toBeNull();
  for (const change of [{ phone: "0241111111" }, { nia: "1234567891" }, { password: "incorrect-password" }])
    await expect(authenticate({ ...d, ...change })).rejects.toThrow(/failed/);
  await expect(register({ ...input, nia, email: "different@example.org" })).rejects.toThrow(/registered/);
  await db.passwordLogin.update({ where: { userId: id }, data: { failures: 7 } });
  await expect(authenticate({ ...d, password: "incorrect-password" })).rejects.toThrow();
  await expect(authenticate(d)).rejects.toThrow();
});
it("rejects incomplete or invalid registration", async () => {
  for (const change of [
    { dob: "2025-02-29" },
    { dob: "2999-01-01" },
    { region: "Unknown" },
    { consent: "" },
    { password: "short" },
    { nia: "abc" },
    { phone: "123" },
    { constituency: " " },
    { constituency: "Guan" },
    { constituency: "Nonexistent" },
    { firstName: "" },
    { lastName: "" },
  ])
    await expect(register({ ...input, ...change })).rejects.toThrow();
});
it("enforces the current role and completed MFA for dashboard access", async () => {
  const id = await register(input);
  const token = await createSession(id);
  const s = (await sessionState(token))!;
  await expect(adminOverview(id, s.sessionId)).rejects.toThrow();
  await db.user.update({ where: { id }, data: { role: "admin" } });
  expect((await sessionState(token))?.needs).toBe("setup");
  await expect(adminOverview(id, s.sessionId)).rejects.toThrow();
  await db.session.update({ where: { id: s.sessionId }, data: { mfaAt: new Date(), mfaMethod: "totp" } });
  expect((await adminOverview(id, s.sessionId)).registered).toBe(1);
  await db.user.update({ where: { id }, data: { role: "citizen" } });
  await expect(adminOverview(id, s.sessionId)).rejects.toThrow();
});

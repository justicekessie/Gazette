import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { sha256, unseal } from "@/lib/crypto";
import { base32Encode, hotp, totpCode, verifyTotp, normaliseRecoveryCode } from "@/lib/totp";
import { createSession, sessionState, userForToken } from "@/lib/services/identity";
import {
  beginTwoFactorSetup, confirmTwoFactorSetup, disableTwoFactor, MAX_MFA_ATTEMPTS, regenerateRecoveryCodes, resetTwoFactor, twoFactorStatus, verifySecondFactor,
} from "@/lib/services/two-factor";
import { deleteAccount, exportAccountData } from "@/lib/services/account";
import { reset, user } from "./fixtures";

beforeEach(reset);

const sid = (token: string) => sha256(token);
async function secretOf(userId: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
  return unseal(u.totpSecret!);
}
/** A valid code that has not been used yet (tests run within one 30-second step). */
async function freshCode(userId: string) {
  await db.user.update({ where: { id: userId }, data: { totpLastStep: null } });
  return totpCode(await secretOf(userId));
}
async function enrol(userId: string, token?: string) {
  await beginTwoFactorSetup(userId);
  return confirmTwoFactorSetup(userId, totpCode(await secretOf(userId)), token ? sid(token) : undefined);
}
const actions = async (userId: string) => (await db.auditEvent.findMany({ where: { OR: [{ actorId: userId }, { target: `user:${userId}` }] }, orderBy: { seq: "asc" } })).map((e) => e.action);

describe("TOTP (RFC 6238 test vectors, 6 digits)", () => {
  const key = base32Encode(Buffer.from("12345678901234567890"));
  it("matches the reference codes", () => {
    expect(totpCode(key, 59_000)).toBe("287082");
    expect(totpCode(key, 1_111_111_109_000)).toBe("081804");
    expect(totpCode(key, 1_234_567_890_000)).toBe("005924");
    expect(hotp(Buffer.from("12345678901234567890"), 0)).toBe("755224"); // RFC 4226
  });
  it("accepts one step of clock drift and refuses replays", () => {
    const now = 1_234_567_890_000;
    expect(verifyTotp(key, totpCode(key, now - 30_000), { now })).not.toBeNull();
    expect(verifyTotp(key, totpCode(key, now - 90_000), { now })).toBeNull();
    const step = verifyTotp(key, totpCode(key, now), { now })!;
    expect(verifyTotp(key, totpCode(key, now), { now, lastStep: step })).toBeNull();
    expect(verifyTotp(key, "12345", { now })).toBeNull();
  });
  it("normalises recovery codes as typed", () => {
    expect(normaliseRecoveryCode(" ABCD efgh-JK ")).toBe("abcd-efgh-jk");
  });
});

describe("who must use two-factor", () => {
  it("lets a citizen in after the SMS step, without two-factor", async () => {
    const u = await user();
    const t = await createSession(u.id);
    expect((await sessionState(t))!.needs).toBeNull();
    expect((await userForToken(t))!.id).toBe(u.id);
  });

  it("holds an official at the setup step until two-factor is on", async () => {
    for (const role of ["clerk", "speaker", "leader", "moderator", "admin"]) {
      const u = await user(role);
      const t = await createSession(u.id);
      expect((await sessionState(t))!.needs).toBe("setup");
      expect(await userForToken(t)).toBeNull();
    }
  });

  it("requires it of verified MPs and office holders, not of revoked or unverified ones", async () => {
    const mp = await user();
    const t = await createSession(mp.id);
    await db.affiliation.create({ data: { userId: mp.id, kind: "mp", detail: "Ho Central", verifiedAt: null } });
    expect((await sessionState(t))!.needs).toBeNull();
    await db.affiliation.updateMany({ where: { userId: mp.id }, data: { verifiedAt: new Date() } });
    expect((await sessionState(t))!.needs).toBe("setup");
    await db.affiliation.updateMany({ where: { userId: mp.id }, data: { revokedAt: new Date() } });
    expect((await sessionState(t))!.needs).toBeNull();
    const cso = await user();
    await db.affiliation.create({ data: { userId: cso.id, kind: "cso", detail: "Open Data", verifiedAt: new Date() } });
    expect((await sessionState(await createSession(cso.id)))!.needs).toBeNull();
  });

  it("lets demo-mode sessions skip it", async () => {
    const clerk = await user("clerk");
    const t = await createSession(clerk.id, { mfaMethod: "demo" });
    expect((await userForToken(t))!.id).toBe(clerk.id);
  });

  it("drops a session left waiting at the second step for over 15 minutes", async () => {
    const clerk = await user("clerk");
    const t = await createSession(clerk.id);
    await db.session.update({ where: { id: sid(t) }, data: { createdAt: new Date(Date.now() - 16 * 60_000) } });
    expect(await sessionState(t)).toBeNull();
  });

  it("never hands out the encrypted key with the signed-in user", async () => {
    const u = await user();
    const t = await createSession(u.id);
    await enrol(u.id, t);
    expect((await userForToken(t))!.totpSecret).toBeNull();
  });
});

describe("setup", () => {
  it("turns it on with the first code, signs the session in and logs it", async () => {
    const clerk = await user("clerk");
    const t = await createSession(clerk.id);
    const s = await beginTwoFactorSetup(clerk.id);
    expect(s.uri).toMatch(/^otpauth:\/\/totp\/Ghazette%3A/);
    expect(s.qr).toMatch(/^data:image\/png;base64,/);
    await expect(confirmTwoFactorSetup(clerk.id, "000000", sid(t))).rejects.toThrow(/not right/);
    const { recoveryCodes } = await confirmTwoFactorSetup(clerk.id, totpCode(await secretOf(clerk.id)), sid(t));
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect((await userForToken(t))!.id).toBe(clerk.id);
    expect(await actions(clerk.id)).toEqual(["account.2fa.enabled"]);
    // Codes are stored only as hashes.
    const rows = await db.recoveryCode.findMany({ where: { userId: clerk.id } });
    expect(rows.some((r) => recoveryCodes.includes(r.codeHash))).toBe(false);
    // Already on: starting again means moving to a new phone, which needs proof.
    await expect(beginTwoFactorSetup(clerk.id, { sessionId: sid(t) })).rejects.toThrow(/current authenticator app/);
  });

  it("makes other open sessions ask for the code", async () => {
    const u = await user();
    const a = await createSession(u.id);
    const b = await createSession(u.id);
    await enrol(u.id, a);
    expect((await sessionState(a))!.needs).toBeNull();
    expect((await sessionState(b))!.needs).toBe("verify");
  });
});

describe("the second step at sign-in", () => {
  it("accepts the app's code once", async () => {
    const clerk = await user("clerk");
    await enrol(clerk.id);
    const t = await createSession(clerk.id);
    expect((await sessionState(t))!.needs).toBe("verify");
    const code = await freshCode(clerk.id);
    expect((await verifySecondFactor(sid(t), code)).method).toBe("totp");
    expect((await userForToken(t))!.id).toBe(clerk.id);
    // The same code cannot open a second session.
    const t2 = await createSession(clerk.id);
    await expect(verifySecondFactor(sid(t2), code)).rejects.toThrow(/not right/);
  });

  it("accepts each recovery code once and logs its use", async () => {
    const mod = await user("moderator");
    const { recoveryCodes } = await enrol(mod.id);
    const t = await createSession(mod.id);
    const r = await verifySecondFactor(sid(t), recoveryCodes[0].toUpperCase());
    expect(r).toEqual({ method: "recovery", recoveryCodesLeft: 9 });
    const t2 = await createSession(mod.id);
    await expect(verifySecondFactor(sid(t2), recoveryCodes[0])).rejects.toThrow(/not right/);
    expect(await actions(mod.id)).toEqual(["account.2fa.enabled", "account.2fa.recovery_used"]);
    expect((await twoFactorStatus(mod.id)).recoveryCodesLeft).toBe(9);
  });

  it(`ends the session after ${MAX_MFA_ATTEMPTS} wrong codes`, async () => {
    const sp = await user("speaker");
    await enrol(sp.id);
    const t = await createSession(sp.id);
    for (let i = 1; i < MAX_MFA_ATTEMPTS; i++) await expect(verifySecondFactor(sid(t), "000000")).rejects.toThrow(/tr(y|ies) left/);
    await expect(verifySecondFactor(sid(t), "000000")).rejects.toThrow(/Sign in again/);
    expect(await sessionState(t)).toBeNull();
  });
});

describe("managing it", () => {
  it("makes new recovery codes with a current code; old ones stop working", async () => {
    const u = await user("clerk");
    const me = await createSession(u.id);
    const { recoveryCodes: old } = await enrol(u.id, me);
    await expect(regenerateRecoveryCodes(u.id, sid(me), "000000")).rejects.toThrow(/not right/);
    const { recoveryCodes: fresh } = await regenerateRecoveryCodes(u.id, sid(me), await freshCode(u.id));
    const t = await createSession(u.id);
    await expect(verifySecondFactor(sid(t), old[1])).rejects.toThrow(/not right/);
    await verifySecondFactor(sid(t), fresh[1]);
    expect(await actions(u.id)).toContain("account.2fa.recovery_regenerated");
  });

  it("lets a citizen turn it off, but not an official", async () => {
    const c = await user();
    const me = await createSession(c.id);
    await enrol(c.id, me);
    await disableTwoFactor(c.id, sid(me), await freshCode(c.id));
    expect((await twoFactorStatus(c.id)).enabled).toBe(false);
    expect(await db.recoveryCode.count({ where: { userId: c.id } })).toBe(0);
    expect(await actions(c.id)).toContain("account.2fa.disabled");

    const clerk = await user("clerk");
    const cs = await createSession(clerk.id);
    await enrol(clerk.id, cs);
    await expect(disableTwoFactor(clerk.id, sid(cs), await freshCode(clerk.id))).rejects.toThrow(/required/);
  });

  it("lets the Clerk or an admin reset someone who lost their phone, with a reason on the record", async () => {
    const clerk = await user("clerk");
    const admin = await user("admin");
    const mp = await user();
    await db.affiliation.create({ data: { userId: mp.id, kind: "mp", detail: "Ho Central", verifiedAt: new Date() } });
    await enrol(mp.id);
    await enrol(admin.id);
    const t = await createSession(mp.id);

    await expect(resetTwoFactor(mp, mp.id, "lost my phone")).rejects.toThrow(/Only an administrator or the Clerk/);
    await expect(resetTwoFactor(clerk, mp.id, "")).rejects.toThrow(/reason/);
    await expect(resetTwoFactor(clerk, admin.id, "seen in person")).rejects.toThrow(/Only an administrator/);
    await expect(resetTwoFactor(admin, admin.id, "seen in person")).rejects.toThrow(/your own/);

    await resetTwoFactor(clerk, mp.id, "Seen in person with Ghana Card");
    expect(await sessionState(t)).toBeNull();
    expect((await twoFactorStatus(mp.id)).enabled).toBe(false);
    // Next sign-in: set it up again.
    expect((await sessionState(await createSession(mp.id)))!.needs).toBe("setup");
    const ev = await db.auditEvent.findFirstOrThrow({ where: { action: "account.2fa.reset" } });
    expect(ev.actorId).toBe(clerk.id);
    expect(ev.target).toBe(`user:${mp.id}`);
    expect(JSON.parse(ev.data).reason).toBe("Seen in person with Ghana Card");
  });
});

describe("review fixes", () => {
  it("cannot get more than 5 guesses by sending them at once", async () => {
    const sp = await user("speaker");
    await enrol(sp.id);
    const t = await createSession(sp.id);
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => verifySecondFactor(sid(t), "000000")));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(await sessionState(t)).toBeNull();
    const failures = await Promise.allSettled([verifySecondFactor(sid(t), "000000")]);
    expect(failures[0].status).toBe("rejected");
  });

  it("limits wrong codes on account changes too", async () => {
    const c = await user();
    const me = await createSession(c.id);
    await enrol(c.id, me);
    for (let i = 1; i < MAX_MFA_ATTEMPTS; i++) await expect(regenerateRecoveryCodes(c.id, sid(me), "000000")).rejects.toThrow(/left/);
    await expect(regenerateRecoveryCodes(c.id, sid(me), "000000")).rejects.toThrow(/Sign in again/);
    expect(await sessionState(me)).toBeNull();
  });

  it("moves to a new phone after signing in with a recovery code; the old key stops working", async () => {
    const mp = await user("moderator");
    const { recoveryCodes } = await enrol(mp.id);
    const oldKey = await secretOf(mp.id);
    const t = await createSession(mp.id);
    await verifySecondFactor(sid(t), recoveryCodes[0]);
    const other = await createSession(mp.id);
    await verifySecondFactor(sid(other), recoveryCodes[1]);

    await beginTwoFactorSetup(mp.id, { sessionId: sid(t) }); // no more proof needed right after recovery
    // Until confirmed, the old key still works.
    expect(await secretOf(mp.id)).toBe(oldKey);
    const pending = unseal((await db.user.findUniqueOrThrow({ where: { id: mp.id } })).totpPendingSecret!);
    const { recoveryCodes: fresh } = await confirmTwoFactorSetup(mp.id, totpCode(pending), sid(t));
    expect(fresh).toHaveLength(10);
    expect(await secretOf(mp.id)).toBe(pending);
    expect((await sessionState(t))!.needs).toBeNull();
    expect((await sessionState(other))!.needs).toBe("verify");
    const t2 = await createSession(mp.id);
    await expect(verifySecondFactor(sid(t2), totpCode(oldKey, Date.now() + 30_000))).rejects.toThrow(/not right/);
    await expect(verifySecondFactor(sid(t2), recoveryCodes[2])).rejects.toThrow(/not right/);
    expect(await actions(mp.id)).toContain("account.2fa.replaced");
  });

  it("needs a current code or a recovery code to move phones otherwise", async () => {
    const c = await user();
    const me = await createSession(c.id);
    const { recoveryCodes } = await enrol(c.id, me);
    await expect(beginTwoFactorSetup(c.id, { sessionId: sid(me) })).rejects.toThrow(/recovery codes/);
    await expect(beginTwoFactorSetup(c.id, { sessionId: sid(me), proof: "zzzz-zzzz-zz" })).rejects.toThrow(/not right/);
    await beginTwoFactorSetup(c.id, { sessionId: sid(me), proof: recoveryCodes[3] });
    expect((await twoFactorStatus(c.id)).recoveryCodesLeft).toBe(9);
    await beginTwoFactorSetup(c.id, { sessionId: sid(me), proof: await freshCode(c.id) });
  });

  it("forgets old approvals when two-factor is turned off and on again", async () => {
    const c = await user();
    const a = await createSession(c.id);
    await enrol(c.id, a);
    const b = await createSession(c.id);
    await verifySecondFactor(sid(b), await freshCode(c.id));
    await disableTwoFactor(c.id, sid(b), await freshCode(c.id));
    await enrol(c.id, b);
    expect((await sessionState(b))!.needs).toBeNull();
    expect((await sessionState(a))!.needs).toBe("verify");
  });
});

describe("data rights", () => {
  it("exports two-factor status without the key or the codes", async () => {
    const u = await user();
    const t = await createSession(u.id);
    const { recoveryCodes } = await enrol(u.id, t);
    const out = await exportAccountData(u.id);
    expect(out.twoFactorSignIn.enabled).toBe(true);
    expect(out.twoFactorSignIn.recoveryCodes).toHaveLength(10);
    const json = JSON.stringify(out);
    const dbu = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(json).not.toContain(dbu.totpSecret!);
    expect(json).not.toContain(await secretOf(u.id));
    expect(recoveryCodes.some((c) => json.includes(c))).toBe(false);
    expect(json).not.toContain("codeHash");
  });

  it("removes the key and codes when the account is deleted", async () => {
    const u = await user();
    await enrol(u.id);
    await deleteAccount(u, "DELETE");
    const dbu = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(dbu.totpSecret).toBeNull();
    expect(dbu.totpEnabledAt).toBeNull();
    expect(await db.recoveryCode.count({ where: { userId: u.id } })).toBe(0);
  });
});

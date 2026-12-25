import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as G from "@/lib/services/governance";
import * as S from "@/lib/services/settings";
import { createProposal } from "@/lib/services/proposals";
import { audit } from "@/lib/services/audit";
import { bill, reset, user } from "./fixtures";

beforeEach(async () => { await reset(); await db.setting.deleteMany(); });

describe("Moderation additions", () => {
  it("sensitive mode holds every new proposal for a moderator", async () => {
    const b = await bill();
    const clause = await db.clause.findFirstOrThrow({ where: { billId: b.id } });
    await expect(G.setSensitiveMode(await user(), b.slug, true, "Personal stories")).rejects.toThrow(/moderators/);
    await G.setSensitiveMode(await user("moderator"), b.slug, true, "Proposals here often include personal stories.");
    const p = await createProposal(await user(), { billSlug: b.slug, clauseKey: clause.key, type: "keep", reason: "This clause protects people like me." }, { useAI: false });
    expect(p.moderation).toBe("held");
  });

  it("maintenance mode pauses new input", async () => {
    const b = await bill();
    const clause = await db.clause.findFirstOrThrow({ where: { billId: b.id } });
    const admin = await user("admin");
    await S.setMaintenance(admin, true, "");
    await expect(createProposal(await user(), { billSlug: b.slug, clauseKey: clause.key, type: "keep", reason: "This clause protects people like me." }, { useAI: false })).rejects.toThrow(/paused|maintenance/i);
    await S.setMaintenance(admin, false, "");
    await expect(S.assertOpen()).resolves.toBeUndefined();
  });

  it("keeps every edition of the rules", async () => {
    const admin = await user("admin");
    await expect(S.publishRules(await user("moderator"), S.DEFAULT_RULES + "\n- More.", "Added a line")).rejects.toThrow(/administrator/);
    await S.publishRules(admin, S.DEFAULT_RULES + "\n\n## Links\nLinks to news reports are welcome.", "Links are welcome");
    const all = await S.rulebook();
    expect(all.map((r) => r.version)).toEqual([2, 1]);
    await expect(S.publishRules(admin, all[0].body, "Nothing")).rejects.toThrow(/Nothing has changed/);
  });

  it("counts takedown requests by outcome", async () => {
    const mod = await user("moderator"), admin = await user("admin");
    const t = await G.recordTakedown(mod, { authority: "A district court", reference: "Suit 12/2026", target: "A reply naming a witness", receivedAt: new Date().toISOString().slice(0, 10) });
    await expect(G.decideTakedown(mod, t.id, "complied", "Court order names a protected witness.")).rejects.toThrow(/administrator/);
    await G.decideTakedown(admin, t.id, "complied", "Court order names a protected witness.");
    const from = new Date(Date.now() - 86_400_000), to = new Date(Date.now() + 86_400_000);
    expect(await G.takedownCounts(from, to)).toMatchObject({ received: 1, complied: 1 });
  });
});

describe("Administration additions", () => {
  it("needs a second administrator to change a role", async () => {
    const a1 = await user("admin"), a2 = await user("admin"), target = await user();
    const r = await G.requestRoleChange(a1, { userId: target.id, role: "moderator", reason: "Joining the moderation team." });
    await expect(G.decideRoleChange(a1, r.id, true)).rejects.toThrow(/second administrator/);
    await G.decideRoleChange(a2, r.id, true);
    expect((await db.user.findUniqueOrThrow({ where: { id: target.id } })).role).toBe("moderator");
  });

  it("tracks data requests against the 30-day target", async () => {
    await expect(G.submitDataRequest(null, { kind: "access", detail: "Please send me my data." })).rejects.toThrow(/email address or phone/);
    const r = await G.submitDataRequest(await user(), { kind: "delete", detail: "Please delete my phone number." });
    expect(Math.round((r.dueAt.getTime() - Date.now()) / 86_400_000)).toBe(30);
    await G.closeDataRequest(await user("admin"), r.id, "done", "Your phone number has been deleted.");
    expect((await db.dataRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("done");
  });

  it("anchors the chain once a day and notices if history changes", async () => {
    await audit(null, "test.event", "x", {});
    const first = await G.anchorChain();
    expect(first.created).toBe(true);
    expect((await G.anchorChain()).created).toBe(false);
    expect((await G.anchors())[0].holds).toBe(true);
    await db.chainAnchor.update({ where: { id: first.anchor!.id }, data: { hash: "0".repeat(64) } });
    expect((await G.anchors())[0].holds).toBe(false);
  });
});

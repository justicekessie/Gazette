import { afterEach, expect, it, vi } from "vitest";
import { rankClauses, audiences } from "@/lib/guide";
import { recordsSchema, publishable } from "@/lib/records";
import { identityProvider } from "@/lib/identity/provider";
import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";
import { setWhatsapp, deliverWhatsApp } from "@/lib/services/whatsapp";
import { user, reset } from "./fixtures";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("resolves direct citations before audience matches and does not guess missing clauses", () => {
  const items = [
    { num: 1, heading: "Employment", text: "Worker safety" },
    { num: 3, heading: "Fees", text: "Company licences" },
  ];
  expect(rankClauses(items, "", audiences.Businesses)).toEqual([items[1]]);
  expect(rankClauses(items, "Clause 1", audiences.Businesses)).toEqual([items[0]]);
  expect(rankClauses(items, "Clause 2", audiences.Businesses)).toEqual([]);
});
it("requires provenance and suppresses small opinion cells", () => {
  expect(recordsSchema.safeParse({ votes: [{ member: "A" }] }).success).toBe(false);
  expect(publishable({ support: 200, oppose: 5, unsure: 20 })).toBe(false);
  expect(publishable({ support: 10, oppose: 0, unsure: 10 })).toBe(true);
});
it("requires matching SIM and liveness before approving identity", async () => {
  vi.stubEnv("IDENTITY_PROVIDER", "gateway")
    .stubEnv("IDENTITY_GATEWAY_URL", "https://example.invalid")
    .stubEnv("IDENTITY_GATEWAY_TOKEN", "test");
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  for (const flags of [
    { liveness: false, simMatch: true },
    { liveness: true, simMatch: false },
    { liveness: true, simMatch: true },
  ]) {
    mock.mockResolvedValueOnce(Response.json({ verified: true, region: "Ashanti", ...flags }));
    const result = await identityProvider().lookupCard("GHA-123456789-0", "0240000000");
    expect(!!result).toBe(flags.liveness && flags.simMatch);
  }
});
it("restricts alerts to the registered phone, retries failures and avoids repeating accepted digests", async () => {
  await reset();
  vi.stubEnv("IDENTITY_PROVIDER", "gateway")
    .stubEnv("DEMO_MODE", "false")
    .stubEnv("WHATSAPP_API_VERSION", "v22.0")
    .stubEnv("WHATSAPP_NUMBER_ID", "123")
    .stubEnv("WHATSAPP_TOKEN", "test")
    .stubEnv("WHATSAPP_TEMPLATE", "digest");
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ messages: [{ id: "ok" }] }));
  vi.stubGlobal("fetch", mock);
  const u = await user("citizen", { phoneHash: hmac("0240000000") });
  expect(await setWhatsapp(u.id, "0240000001")).toBe(false);
  expect(await setWhatsapp(u.id, "0240000000")).toBe(true);
  await db.whatsAppPreference.update({ where: { userId: u.id }, data: { through: new Date(Date.now() - 60000) } });
  await db.notification.create({
    data: { userId: u.id, type: "input_closing", title: "private title", body: "secret topic", link: "/" },
  });
  expect((await deliverWhatsApp()).failed).toBe(1);
  expect((await deliverWhatsApp()).sent).toBe(1);
  expect((await deliverWhatsApp()).sent).toBe(0);
  expect(mock.mock.calls[1][1].body).not.toContain("secret topic");
  await setWhatsapp(u.id, null);
  expect(await db.whatsAppPreference.count()).toBe(0);
});

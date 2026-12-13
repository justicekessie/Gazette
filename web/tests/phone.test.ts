import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hmac, seal, unseal } from "@/lib/crypto";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { AfricasTalkingGateway } from "@/lib/channels/africastalking";
import { ConsoleGateway } from "@/lib/channels/console";
import { phoneGateway, toE164 } from "@/lib/channels/gateway";
import { handleUssd, newInput, screen, textDigest, USSD_MAX } from "@/lib/channels/ussd";
import { deletePhoneData, dispatchSms, handleInboundSms, purgeChannelData, subscribeBill } from "@/lib/services/phone";
import { deleteAccount, exportAccountData } from "@/lib/services/account";
import { recordStage } from "@/lib/services/clerk";
import { sendClosingReminders } from "@/lib/services/notifications";
import { clauseSourceHash } from "@/lib/services/summaries";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);

const PHONE = "+233244000111";
const CARD = "1234567890"; // GHA-123456789-0

/** Drive a USSD session the way Africa's Talking does: the text accumulates inputs joined by "*". */
function session(phone = PHONE, id = `s-${Math.random()}`) {
  const inputs: string[] = [];
  return async (input?: string) => {
    if (input !== undefined) inputs.push(input);
    const r = await handleUssd("console", { sessionId: id, phone, text: inputs.join("*") });
    expect(r.text.length).toBeLessThanOrEqual(USSD_MAX);
    return r;
  };
}

describe("encryption of stored numbers", () => {
  it("round-trips and rejects tampering", () => {
    const s = seal("0244000111");
    expect(s).not.toContain("0244000111");
    expect(unseal(s)).toBe("0244000111");
    const parts = s.split(".");
    parts[3] = Buffer.from("0599999999").toString("base64url");
    expect(() => unseal(parts.join("."))).toThrow();
  });
});

describe("gateway", () => {
  it("is off without a provider and credentials", () => {
    expect(phoneGateway({} as NodeJS.ProcessEnv)).toBeNull();
    expect(phoneGateway({ SMS_PROVIDER: "africastalking" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(phoneGateway({ SMS_PROVIDER: "africastalking", AT_USERNAME: "u", AT_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)?.name).toBe("africastalking");
    expect(phoneGateway({ SMS_PROVIDER: "console", NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });

  it("parses Africa's Talking webhooks and replies CON/END", async () => {
    const at = new AfricasTalkingGateway({ username: "sandbox", apiKey: "k" });
    expect(at.parseUssd(new URLSearchParams("sessionId=a&phoneNumber=%2B233244000111&text=1*2&serviceCode=*384%23"))).toEqual({ sessionId: "a", phone: "+233244000111", text: "1*2", serviceCode: "*384#" });
    expect(await at.ussdResponse("Menu", false).text()).toBe("CON Menu");
    expect(await at.ussdResponse("Bye", true).text()).toBe("END Bye");
    expect(at.parseInboundSms(new URLSearchParams("from=%2B233244000111&text=STOP&to=1234&id=x"))).toEqual({ phone: "+233244000111", text: "STOP", providerId: "x" });
    expect(at.parseDelivery(new URLSearchParams("id=m1&status=Failed&failureReason=AbsentSubscriber"))).toEqual({ providerId: "m1", delivered: false, failureReason: "AbsentSubscriber" });
  });

  it("sends through the messaging API", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ SMSMessageData: { Recipients: [{ statusCode: 101, status: "Success", messageId: "ATXid_1" }] } }), { status: 201 });
    }) as unknown as typeof fetch;
    const at = new AfricasTalkingGateway({ username: "gazette", apiKey: "secret", senderId: "GAZETTE", fetchImpl });
    expect(await at.send("+233244000111", "Hello")).toEqual({ ok: true, providerId: "ATXid_1" });
    expect(calls[0].url).toBe("https://api.africastalking.com/version1/messaging");
    expect((calls[0].init.headers as Record<string, string>).apiKey).toBe("secret");
    const body = new URLSearchParams(String(calls[0].init.body));
    expect([body.get("username"), body.get("to"), body.get("message"), body.get("from")]).toEqual(["gazette", "+233244000111", "Hello", "GAZETTE"]);
  });

  it("formats numbers", () => {
    expect(toE164("0244000111")).toBe("+233244000111");
    expect(toE164("233244000111")).toBe("+233244000111");
  });
});

describe("USSD helpers", () => {
  it("works out the new input from the cumulative text", () => {
    const d = textDigest;
    expect(newInput(null, "")).toBeNull();
    expect(newInput(d(""), "1")).toBe("1");
    expect(newInput(d("1"), "1*2")).toBe("2");
    expect(newInput(d("1*2"), "1*2*Too costly * unfair")).toBe("Too costly * unfair");
    expect(newInput(d("1*2"), "1*2")).toBeNull();
    expect(d("1*1234567890")).not.toContain("1234567890");
  });

  it("always fits the options on screen", () => {
    const s = screen(["x".repeat(500)], ["1 Support 2 Oppose 3 Unsure", "0 Back"], "Vote saved.");
    expect(s.length).toBeLessThanOrEqual(USSD_MAX);
    expect(s.endsWith("1 Support 2 Oppose 3 Unsure\n0 Back")).toBe(true);
  });
});

describe("USSD menu", () => {
  it("lets a new person read a clause, verify with a Ghana Card and vote, once", async () => {
    const b = await bill();
    const s2 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s2" } });
    // Only an approved summary written for the current wording is shown; a draft one is not.
    await db.plainSummary.create({ data: { billId: b.id, clauseId: s2.id, text: "Institutions may charge a fair fee for data.", status: "approved", engine: "human", sourceHash: clauseSourceHash(s2.text) } });
    const s3 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s3" } });
    await db.plainSummary.create({ data: { billId: b.id, clauseId: s3.id, text: "Draft summary nobody approved yet.", status: "draft", engine: "openai", sourceHash: clauseSourceHash(s3.text) } });
    const go = session();
    expect((await go()).text).toMatch(/1 Bills/);
    expect((await go("1")).text).toMatch(/1 \*Public Data Access Bill/);
    expect((await go("1")).text).toMatch(/Votes open till/);
    expect((await go("2")).text).toMatch(/2 2\. Fees/);
    const clause = await go("2");
    expect(clause.text).toMatch(/fair fee/);
    expect(clause.text).toMatch(/1 Support 2 Oppose 3 Unsure/);
    expect((await go("2")).text).toMatch(/Ghana Card.*\n1 I agree/s);
    expect((await go("1")).text).toMatch(/10 digits/);
    expect((await go(CARD)).text).toMatch(/Why\?/);
    // The session never stores the card digits typed into it.
    expect(JSON.stringify(await db.ussdSession.findMany())).not.toContain(CARD);
    expect(await db.user.count({ where: { phoneHash: hmac("0244000111") } })).toBe(1);
    const saved = await go("Fees shut out poor citizens");
    expect(saved.text).toMatch(/Vote saved: Oppose/);
    expect(saved.text).toMatch(/Your vote: Oppose/);
    const next = await go("5");
    expect(next.text).toMatch(/3\. Requests/);
    expect(next.text).not.toMatch(/Draft summary/);

    const votes = await db.clauseVote.findMany();
    expect(votes).toHaveLength(1);
    expect(votes[0]).toMatchObject({ stance: "oppose", reason: "Fees shut out poor citizens", channel: "ussd" });
    const u = await db.user.findFirstOrThrow({ where: { phoneHash: hmac("0244000111") } });
    expect(u.consentVersion).toBe(PRIVACY_NOTICE_VERSION);
    expect(await db.auditEvent.count({ where: { action: "user.verified", data: { contains: "ussd" } } })).toBe(1);

    // A repeated request with the same text (a network retry) changes nothing.
    await handleUssd("console", { sessionId: "retry", phone: PHONE, text: "" });
    await handleUssd("console", { sessionId: "retry", phone: PHONE, text: "" });
    expect(await db.clauseVote.count()).toBe(1);
  });

  it("goes straight to the vote for a known caller, and refuses when voting is closed", async () => {
    const open = await bill();
    await user("citizen", { phoneHash: hmac("0244000111"), consentVersion: PRIVACY_NOTICE_VERSION });
    const go = session();
    await go(); await go("1"); await go("1"); await go("2"); await go("1");
    expect((await go("1")).text).toMatch(/Why\?/);
    expect((await go("0")).text).toMatch(/Vote saved: Support/);
    expect(await db.clauseVote.count({ where: { billId: open.id } })).toBe(1);

    await db.bill.update({ where: { id: open.id }, data: { stage: "committee" } });
    const go2 = session();
    await go2(); await go2("1"); await go2("1"); await go2("2");
    const shown = await go2("1");
    expect(shown.text).not.toMatch(/1 Support/);
    expect((await go2("2")).text).toMatch(/Voting is closed/);
  });

  it("supports several people on one phone and refuses a card verified with another phone", async () => {
    await bill();
    await user("citizen", { phoneHash: hmac("0244000111"), consentVersion: PRIVACY_NOTICE_VERSION });
    const go = session();
    await go();
    expect((await go("5")).text).toMatch(/I agree/);
    await go("1");
    expect((await go("2222222222")).text).toMatch(/Verified/);
    expect(await db.user.count({ where: { phoneHash: hmac("0244000111") } })).toBe(2);

    const other = session("+233200000999");
    expect((await other()).text).not.toMatch(/5 Use another/);
    await other("1"); await other("1"); await other("2"); await other("1");
    await other("1"); // Support: asks for consent first
    await other("1"); // I agree
    expect((await other("2222222222")).text).toMatch(/another phone number/);
  });

  it("changes the region votes count under", async () => {
    const u = await user("citizen", { phoneHash: hmac("0244000111"), consentVersion: PRIVACY_NOTICE_VERSION });
    const go = session();
    await go();
    expect((await go("3")).text).toMatch(/Your region: Ashanti/);
    await go("1");
    expect((await go("9")).text).toMatch(/1 Northern/);
    expect((await go("1")).text).toMatch(/Region saved/);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).region).toBe("Northern");
    // The same cooldown as the website: a second change straight away is refused.
    await go("1");
    expect((await go("2")).text).toMatch(/change your region again from/);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).region).toBe("Northern");
  });
});

describe("SMS alerts", () => {
  it("subscribes with consent, alerts on a stage change, and STOP deletes the number", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { urgent: true } });
    const go = session();
    await go(); await go("1"); await go("1");
    expect((await go("3")).text).toMatch(/encrypted.*\n1 I agree/s);
    expect((await go("1")).text).toMatch(/SMS alerts on/);
    const contact = await db.phoneContact.findUniqueOrThrow({ where: { phoneHash: hmac("0244000111") } });
    expect(contact.phoneEnc).not.toContain("244000111");

    const clerk = await user("clerk");
    await recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: new Date().toISOString().slice(0, 10) });
    const gw = new ConsoleGateway();
    expect(await dispatchSms(gw)).toEqual({ sent: 1, failed: 0 });
    expect(gw.sent[0].to).toBe("+233244000111");
    expect(gw.sent[0].message).toMatch(/reached First reading.*STOP/);
    expect(await dispatchSms(gw)).toEqual({ sent: 0, failed: 0 });

    await handleInboundSms({ phone: PHONE, text: "stop" });
    expect(await db.phoneContact.count()).toBe(0);
    expect(await db.smsSubscription.count()).toBe(0);
    await dispatchSms(gw);
    expect(gw.sent[1].message).toMatch(/alerts stopped/);
    expect(await db.auditEvent.count({ where: { action: "sms.stop" } })).toBe(1);
    // No audit event holds the number.
    expect(await db.auditEvent.count({ where: { data: { contains: "244000111" } } })).toBe(0);
  });

  it("sends the closing reminder once per subscriber", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { inputClosesAt: new Date(Date.now() + 2 * 86_400_000) } });
    await subscribeBill({ local: "0244000111", hash: hmac("0244000111") }, b.id, true);
    await sendClosingReminders();
    await sendClosingReminders();
    const queued = await db.smsOutbox.findMany();
    expect(queued).toHaveLength(1);
    expect(queued[0].body).toMatch(/close in 2 days/);
  });

  it("answers DATA and HELP, and purges old texts and sessions", async () => {
    await user("citizen", { phoneHash: hmac("0244000111") });
    await handleInboundSms({ phone: PHONE, text: "DATA" });
    await handleInboundSms({ phone: PHONE, text: "what is this" });
    const gw = new ConsoleGateway();
    await dispatchSms(gw);
    expect(gw.sent[0].message).toMatch(/1 account \(Ashanti\).*No SMS alerts/);
    expect(gw.sent[1].message).toMatch(/Text STOP/);
    const later = new Date(Date.now() + 8 * 86_400_000);
    expect((await purgeChannelData(later)).texts).toBe(2);
  });

  it("retries a failed send and gives up after three attempts", async () => {
    await handleInboundSms({ phone: PHONE, text: "HELP" });
    const failing = { ...new ConsoleGateway(), name: "x", send: async () => ({ ok: false, error: "Down" }) } as unknown as ConsoleGateway;
    for (let i = 0; i < 4; i++) await dispatchSms(failing);
    const row = await db.smsOutbox.findFirstOrThrow();
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
  });
});

describe("data rights", () => {
  it("exports the number and alerts, and account deletion removes them", async () => {
    const b = await bill();
    const u = await user("citizen", { phoneHash: hmac("0244000111") });
    await subscribeBill({ local: "0244000111", hash: hmac("0244000111") }, b.id, true);
    const data = await exportAccountData(u.id);
    expect(data.smsAlerts?.number).toBe("0244000111");
    expect(data.smsAlerts?.bills).toHaveLength(1);
    await deleteAccount(u, "DELETE");
    expect(await db.phoneContact.count()).toBe(0);
  });

  it("keeps alerts when another live account shares the phone", async () => {
    const b = await bill();
    const a = await user("citizen", { phoneHash: hmac("0244000111") });
    await user("citizen", { phoneHash: hmac("0244000111") });
    await subscribeBill({ local: "0244000111", hash: hmac("0244000111") }, b.id, true);
    await deleteAccount(a, "DELETE");
    expect(await db.phoneContact.count()).toBe(1);
    await db.$transaction((tx) => deletePhoneData(tx, hmac("0244000111")));
    expect(await db.phoneContact.count()).toBe(0);
  });

  it("deletes an account from the USSD menu", async () => {
    const u = await user("citizen", { phoneHash: hmac("0244000111"), consentVersion: PRIVACY_NOTICE_VERSION });
    const go = session();
    await go(); await go("4");
    expect((await go("4")).text).toMatch(/Delete your account\?/);
    const r = await go("1");
    expect(r.end).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).deletedAt).toBeInstanceOf(Date);
  });
});

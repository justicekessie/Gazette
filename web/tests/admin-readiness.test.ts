import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adminDetails } from "@/lib/services/admin";
import { reset } from "./fixtures";

/**
 * The readiness strip is how an administrator finds out that an AI key is missing. Most AI features
 * fall back to a cruder method instead of failing, so without this they go quiet: that is how a
 * deployment ran for weeks with themes grouped by keyword and every summary written by hand.
 */

const KEYS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "AI_ENABLED", "ELEVENLABS_API_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  await reset();
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

const find = (services: Awaited<ReturnType<typeof adminDetails>>["services"], name: string) => services.find((s) => s.name === name)!;

describe("administration readiness strip", () => {
  it("names every place the platform asks an AI for help", async () => {
    const { services } = await adminDetails();
    for (const name of ["Drafting checks", "Proposal screening", "Plain summaries", "Input themes", "Bill import", "Ask Ghazette", "Bill guide", "Reading aloud", "Device notices"]) {
      expect(find(services, name), `${name} is missing from the readiness strip`).toBeTruthy();
    }
  });

  it("says, with no OpenAI key, what each feature does instead and which key is missing", async () => {
    const { services } = await adminDetails();
    expect(find(services, "Input themes")).toMatchObject({ state: "fallback", note: "Grouped by keyword", env: "OPENAI_API_KEY" });
    expect(find(services, "Bill import")).toMatchObject({ state: "fallback", note: "Clauses split by rules", env: "OPENAI_API_KEY" });
    expect(find(services, "Ask Ghazette")).toMatchObject({ state: "fallback", env: "OPENAI_API_KEY" });
    expect(find(services, "Bill guide")).toMatchObject({ state: "fallback", env: "OPENAI_API_KEY" });
    // Summaries have no fallback: without a key nobody can draft one with AI at all.
    expect(find(services, "Plain summaries")).toMatchObject({ state: "off", note: "Written by hand only", env: "OPENAI_API_KEY" });
  });

  it("separates the two providers, so one key does not vouch for the other", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const { services } = await adminDetails();
    expect(find(services, "Drafting checks").state).toBe("on");
    expect(find(services, "Proposal screening").state).toBe("on");
    expect(find(services, "Drafting checks").note).toMatch(/^Claude · /);
    expect(find(services, "Plain summaries").state).toBe("off");
    expect(find(services, "Input themes").state).toBe("fallback");
  });

  it("reports every AI feature as on, naming its model, once every key is set", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.ELEVENLABS_API_KEY = "el-test";
    process.env.VAPID_PUBLIC_KEY = "vp-test";
    process.env.VAPID_PRIVATE_KEY = "vk-test";
    const { services } = await adminDetails();
    for (const name of ["Drafting checks", "Proposal screening", "Plain summaries", "Input themes", "Bill import", "Ask Ghazette", "Bill guide", "Reading aloud", "Device notices"]) {
      expect(find(services, name).state, name).toBe("on");
      expect(find(services, name).env, name).toBeUndefined();
      expect(find(services, name).note, name).toMatch(/^(Claude|OpenAI|ElevenLabs|Web push) · \S+/);
    }
  });

  it("falls back to the reader's own voice when no ElevenLabs key is set", async () => {
    const { services } = await adminDetails();
    expect(find(services, "Reading aloud")).toMatchObject({ state: "fallback", note: "The reader's own device voice", env: "ELEVENLABS_API_KEY" });
  });

  it("keeps the services that are not AI, and leaves the database on", async () => {
    const { services } = await adminDetails();
    expect(find(services, "Database")).toMatchObject({ state: "on", note: "Connected" });
    for (const name of ["Email", "SMS and USSD", "WhatsApp", "Error monitoring"]) expect(find(services, name)).toBeTruthy();
    expect(find(services, "Error monitoring")).toMatchObject({ state: "off" });
    // Only AI rows carry an env hint; the rest are configured elsewhere and already said "Not configured".
    expect(services.filter((s) => s.env).every((s) => /AI|summaries|themes|import|Ask|guide|checks|screening|aloud|notices/i.test(s.name))).toBe(true);
  });
});
